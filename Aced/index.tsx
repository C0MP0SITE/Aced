import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { createRoot } from 'react-dom/client';

// --- TYPE DEFINITIONS ---
type Suit = 'spades' | 'hearts' | 'clubs' | 'diamonds';
type Rank = '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'jack' | 'queen' | 'king' | 'ace';
type SpecialRank = 'joker';

interface Card {
  id: string;
  rank: Rank | SpecialRank;
  suit: Suit | 'black' | 'gold';
  isGold: boolean;
  value: number;
  isDealing?: boolean;
  dealDelay?: number;
}

interface PlayerState {
  name: string;
  hand: Card[];
  sideCards: Card[];
  usedJokers: Card[];
  coins: number;
}

interface CenterCard extends Card {
    isFaceDown: boolean;
}

type GamePhase =
  | 'SETUP' | 'DEALING' | 'START' | 'COIN_TOSS' | 'DICE_ROLL_1'
  | 'SIDE_CARD_CHOICE_WINNER_1' | 'BETTING_1' | 'SIDE_CARD_CHOICE_LOSER_1'
  | 'REVEAL_CENTER' | 'DICE_ROLL_2'
  | 'SIDE_CARD_CHOICE_WINNER_2' | 'BETTING_2' | 'SHOWDOWN'
  | 'ROUND_OVER' | 'GAME_OVER_SCREEN' | 'JOKER_STEAL';

type ShowdownStep = 'idle' | 'reveal-ai' | 'highlight-human' | 'highlight-ai' | 'pre-final-reveal' | 'final-reveal' | 'finished';

interface ShowdownState {
  step: ShowdownStep;
  humanCards: string[];
  aiCards: string[];
  finalCardId: string | null;
}

interface DragState {
  isActive: boolean;
  amount: number;
  cursorX: number;
  cursorY: number;
}

// --- CONSTANTS ---
const RANKS: Rank[] = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'jack', 'queen', 'king', 'ace'];
const SUITS: Suit[] = ['spades', 'hearts', 'clubs', 'diamonds'];
const RANK_VALUES: { [key in Rank | SpecialRank]: number } = { '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8, '9': 9, '10': 10, 'jack': 11, 'queen': 12, 'king': 13, 'ace': 14, 'joker': 10.5 };
const INITIAL_COINS = 1000;
const BUY_IN = 50;
const MINIMUM_BET = 5;

const AI_PROFILES: { name: string }[] = [
    { name: 'Vex' },
    { name: 'Rogue' },
    { name: 'Jynx' },
    { name: 'Cypher' },
    { name: 'Glitch' },
    { name: 'Nyx' },
    { name: 'Raze' },
    { name: 'Zero' }
];

// --- CUSTOM HOOKS & HELPERS ---
const useTypewriter = (text: string, speed = 40, onComplete: () => void) => {
    const [displayText, setDisplayText] = useState('');
    const onCompleteRef = useRef(onComplete);
    onCompleteRef.current = onComplete;

    useEffect(() => {
        if (!text) {
            setDisplayText('');
            return;
        }

        setDisplayText('');
        let i = 0;
        const timerId = setInterval(() => {
            if (i < text.length) {
                i++;
                setDisplayText(text.substring(0, i));
            } else {
                clearInterval(timerId);
                onCompleteRef.current();
            }
        }, speed);

        return () => clearInterval(timerId);
    }, [text, speed]);

    return displayText;
};

const createDeck = (): Card[] => {
  const deck: Card[] = [];
  const goldCardData = [
    { rank: '10', suit: 'spades' }, { rank: '10', suit: 'hearts' },
    { rank: 'jack', suit: 'spades' }, { rank: 'jack', suit: 'hearts' },
    { rank: 'queen', suit: 'spades' }, { rank: 'queen', suit: 'hearts' },
    { rank: 'king', suit: 'spades' }, { rank: 'king', suit: 'hearts' },
    { rank: 'ace', suit: 'spades' },
  ] as { rank: Rank, suit: Suit }[];
  goldCardData.forEach(c => deck.push({ id: `gold-${c.rank}-${c.suit}`, rank: c.rank, suit: c.suit, isGold: true, value: RANK_VALUES[c.rank] }));
  deck.push({ id: 'gold-joker', rank: 'joker', suit: 'gold', isGold: true, value: 10.5 });
  const blackDeckCards = SUITS.flatMap(suit => RANKS.map(rank => {
    if ((rank === 'ace' && suit === 'diamonds') || (rank === 'ace' && suit === 'clubs')) return null;
    return { id: `black-${rank}-${suit}`, rank, suit, isGold: false, value: RANK_VALUES[rank] };
  })).filter(Boolean) as Card[];
  deck.push(...blackDeckCards);
  // Shuffle is done in resetGame
  return deck;
};

const getRankDisplay = (rank?: Rank | SpecialRank) => {
    if (!rank) return '';
    if (rank === 'joker') return '';
    if (rank === 'jack') return 'J';
    if (rank === 'queen') return 'Q';
    if (rank === 'king') return 'K';
    if (rank === 'ace') return 'A';
    return rank;
};
const getRankName = (rank?: Rank | SpecialRank, plural = false): string => {
    if (!rank) return '';
    if (rank === 'joker') return 'Joker' + (plural ? 's' : '');
    const isNumeric = !isNaN(parseInt(rank));
    if (isNumeric) { return plural ? rank + 's' : rank; }
    const name = rank.charAt(0).toUpperCase() + rank.slice(1);
    if (!plural) return name;
    if (rank.endsWith('s')) return name + 'es';
    return name + 's';
};
const getSuitSymbol = (suit?: Suit | 'black' | 'gold') => {
    if (!suit) return '';
    switch (suit) {
        case 'spades': return '♠';
        case 'hearts': return '♥';
        case 'clubs': return '♣';
        case 'diamonds': return '♦';
        case 'gold': return '★';
        case 'black': return '🃏';
        default: return '';
    }
};

// --- HELPER COMPONENTS ---
const CardComponent: React.FC<CardComponentProps> = ({ card, isFlipped, onClick, onUseJoker, isPlayerCard = false, isTargetable = false, isSideCard = false, style, zIndex, isHighlighted, isCleanup, isRevealing, draggable, onDragStart, onDrop, onDragOver, onDragEnd, className = '' }) => {
  const cardClasses = `card ${className} ${isFlipped ? 'flipped' : ''} ${isTargetable ? 'targetable-card' : ''} ${isSideCard ? 'side-card-rotated' : ''} ${isHighlighted ? 'highlighted-card' : ''} ${isCleanup ? 'cleanup' : ''} ${isRevealing ? 'final-reveal-card' : ''} ${card?.isDealing ? 'dealt' : ''}`;
  const canUseJoker = isPlayerCard && card?.rank === 'joker' && onUseJoker;
  const rankDisplay = getRankDisplay(card?.rank);
  const suitSymbol = getSuitSymbol(card?.suit);
  const cardColorClass = card?.isGold ? 'gold-card' : 'black-card';
  const isJoker = card?.rank === 'joker';

  const animationStyle = card?.isDealing ? { animationDelay: `${card.dealDelay || 0}ms` } : {};

  return (
    <div data-id={card?.id} className={cardClasses} onClick={onClick} style={{...style, ...animationStyle, zIndex}} draggable={draggable} onDragStart={onDragStart} onDrop={onDrop} onDragOver={onDragOver} onDragEnd={onDragEnd}>
      <div className={`card-face card-back ${cardColorClass}`}></div>
      <div className={`card-face card-front ${cardColorClass}`}>
        {!isFlipped && card && (
            <>
                <div className={`card-info top-left`}><div className="rank">{rankDisplay}</div>{!isJoker && <div className="suit">{suitSymbol}</div>}</div>
                <div className={`suit-center ${isJoker ? 'joker-art' : ''}`}>{isJoker ? '' : suitSymbol}</div>
                <div className={`card-info bottom-right`}><div className="rank">{rankDisplay}</div>{!isJoker && <div className="suit">{suitSymbol}</div>}</div>
                {canUseJoker && <button className="joker-button" onClick={(e) => { e.stopPropagation(); onUseJoker(); }}>Use</button>}
            </>
        )}
      </div>
    </div>
  );
};
interface CardComponentProps { card?: Card; isFlipped: boolean; onClick?: () => void; onUseJoker?: () => void; isPlayerCard?: boolean; isTargetable?: boolean; isSideCard?: boolean; style?: React.CSSProperties; zIndex?: number; isHighlighted?: boolean; isCleanup?: boolean; isRevealing?: boolean; draggable?: boolean; onDragStart?: (e: React.DragEvent) => void; onDrop?: (e: React.DragEvent) => void; onDragOver?: (e: React.DragEvent) => void; onDragEnd?: (e: React.DragEvent) => void; className?: string; }

const D4DiceComponent = ({ isRolling, result, onClick, isClickable }: { isRolling: boolean, result: number | null, onClick: () => void, isClickable: boolean }) => {
  const isWin = result === 1;
  return (
    <div className={`dice-wrapper-2d ${isClickable ? 'clickable' : ''}`} onClick={isClickable ? onClick : undefined}>
      <div className={`d4-pyramid ${isRolling ? 'rolling' : ''} ${result && !isRolling ? 'stopped' : ''} ${isWin ? 'win' : ''}`}>
        <div className="pyramid-body"></div>
        {isWin && <div className="pyramid-capstone"></div>}
       </div>
       {result && !isRolling && !isWin && <div className="dice-result-display">{result}</div>}
       {isClickable && !isRolling && <div className="dice-click-prompt">Click to Roll</div>}
    </div>
  );
};

const CoinStack = ({ count, name, onMouseDown, innerRef }: { count: number; name?: string; onMouseDown?: (e: React.MouseEvent) => void; innerRef?: React.Ref<HTMLDivElement> }) => {
    const validCount = Number.isFinite(count) ? count : 0;
    const totalCoinsToRender = Math.max(0, Math.ceil(validCount / 5));
    if (totalCoinsToRender === 0 && validCount <= 0) {
      return (
        <div className="player-coin-display">
          {name && <div className="player-name">{name}</div>}
          <div className="coin-stack-container" ref={innerRef}></div>
          <div className="coin-count-display">All In</div>
        </div>
      );
    }

    const coinsPerStack = [
        Math.ceil(totalCoinsToRender / 2),
        Math.floor(totalCoinsToRender / 3),
        Math.max(1, totalCoinsToRender - Math.ceil(totalCoinsToRender / 2) - Math.floor(totalCoinsToRender / 3))
    ].sort((a,b) => b-a);

    return (
        <div className="player-coin-display">
            {name && <div className="player-name">{name}</div>}
            <div className="coin-stack-container" onMouseDown={onMouseDown} ref={innerRef}>
                {[0, 1, 2].map(stackIndex => (
                    <div className="coin-stack" key={stackIndex}>
                        {[...Array(Math.max(0, Math.min(coinsPerStack[stackIndex], 20)))].map((_, i) => (
                            <div key={i} className="coin" style={{ bottom: `${i * 4}px` }} />
                        ))}
                    </div>
                ))}
            </div>
             {validCount > 0 && <div className="coin-count-display">{Math.round(validCount)}</div>}
        </div>
    );
};

const CoinPile = ({ count }: { count: number }) => {
    const validCount = Number.isFinite(count) ? count : 0;
    const positiveCount = Math.max(0, validCount);
    const coinsToRender = Math.ceil(positiveCount / 5);
    const pileCoins = useMemo(() => {
        return [...Array(Math.min(coinsToRender, 50))].map((_, i) => ({
            id: i,
            x: Math.random() * 60 - 30,
            y: Math.random() * 40 - 20,
            rot: 0,
        }));
    }, [coinsToRender]);

    return (
        <div className="coin-pile">
            {pileCoins.map(coin => (
                <div key={coin.id} className="coin" style={{ transform: `translate(${coin.x}px, ${coin.y}px) rotate(${coin.rot}deg)` }} />
            ))}
            {count > 0 && <div className="coin-count-display">{Math.round(count)}</div>}
        </div>
    );
};

const DraggableCoins = ({ amount, position }: { amount: number, position: { x: number, y: number } }) => {
    if (amount <= 0) return null;
    const coinsToRender = Math.ceil(amount / 5);
    return (
        <div className="draggable-coin-stack" style={{ left: `${position.x}px`, top: `${position.y}px` }}>
            {[...Array(Math.min(coinsToRender, 10))].map((_, i) => <div key={i} className="coin" style={{ bottom: `${i * 3}px` }} />)}
            <div className="drag-amount-display">{amount}</div>
        </div>
    );
};

const ShuffleAnimation = () => (
    <div className="shuffle-animation-container">
        {[...Array(20)].map((_, i) => (
            <div key={i} className="card-for-shuffle" style={{ '--i': i } as React.CSSProperties}>
                <div className="card-face card-back black-card"></div>
            </div>
        ))}
    </div>
);

const DeckPile = ({ count, isShuffling }: { count: number, isShuffling: boolean }) => {
    const backCard: Card = { id: 'deck-back', rank: '2', suit: 'spades', isGold: false, value: 2 };
    if (isShuffling) {
        return <div className="deck-pile"><ShuffleAnimation /></div>;
    }
    return (
    <div className={`deck-pile`}>
        {count > 0 && [...Array(Math.min(count, 10))].map((_, i) => (
            <CardComponent key={i} card={backCard} isFlipped={true} style={{ position: 'absolute', transform: `translate(-${i * 1}px, -${i * 1}px)` }} />
        ))}
        {count > 0 && <div className="deck-count">{count}</div>}
    </div>
    );
};

const DiscardPile = ({ count }: { count: number }) => {
    if (count === 0) return null;
    const backCard: Card = { id: 'discard-back', rank: 'ace', suit: 'spades', isGold: true, value: 14 };
    return (
        <div className="deck-pile discard-pile">
            {count > 0 && [...Array(Math.min(count, 10))].map((_, i) => (
                <CardComponent key={i} card={backCard} isFlipped={false} style={{ position: 'absolute', transform: `translate(${i * 1}px, -${i * 1}px) rotate(15deg)` }} />
            ))}
            {count > 0 && <div className="deck-count">{count}</div>}
        </div>
    );
};

const GameOverScreen = ({ winnerName, onReset }: { winnerName: string; onReset: () => void; }) => {
    const isHumanWinner = winnerName !== AI_PROFILES.find(p => p.name === winnerName)?.name;
    return (
    <div className="game-over-overlay">
      <div className="game-over-content">
        {isHumanWinner ? (
          <>
            <h1 className="win-text">{winnerName} is the Champion!</h1>
            <div className="confetti-container">{[...Array(150)].map((_, i) => (<div key={i} className="confetti" style={{ '--i': i } as React.CSSProperties}/>))}</div>
          </>
        ) : <h1 className="lose-text">{winnerName} Wins!</h1>}
        <button onClick={onReset}>Play Again</button>
      </div>
    </div>
  );
};

const AILogPanel = ({ logs, isVisible, onClose }: { logs: string[], isVisible: boolean, onClose: () => void }) => {
    if (!isVisible) return null;
    const logContentRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        if (logContentRef.current) {
            logContentRef.current.scrollTop = 0;
        }
    }, [logs]);

    return (
        <div className="ai-log-overlay" onClick={onClose}>
            <div className="ai-log-panel" onClick={e => e.stopPropagation()}>
                <div className="ai-log-header">
                    <h3>AI Decision Log</h3>
                    <button onClick={onClose} aria-label="Close AI Log">&times;</button>
                </div>
                <div className="ai-log-content" ref={logContentRef}>
                    {logs.length === 0 && <div>No AI actions logged yet for this round...</div>}
                    {logs.map((log, i) => <div key={i}>{log}</div>)}
                </div>
            </div>
        </div>
    );
};

// --- HELPER COMPONENT FOR COIN TOSS ---
const CoinFlipAnimation = ({ playerChoice, onFlipEnd }: { playerChoice: 'heads' | 'tails', onFlipEnd: (result: 'heads' | 'tails') => void }) => {
    const [result, setResult] = useState<'heads' | 'tails' | null>(null);

    useEffect(() => {
        // Decide result immediately to drive the animation
        const flipResult = Math.random() < 0.5 ? 'heads' : 'tails';
        setResult(flipResult);

        // Callback after animation + pause
        const timer = setTimeout(() => {
            onFlipEnd(flipResult);
        }, 4500); // Animation is 3s, then wait 1.5s

        return () => clearTimeout(timer);
    }, [playerChoice, onFlipEnd]);

    // Render a placeholder until the result is decided to prevent a flicker.
    if (!result) {
        return (
            <div className="coin-flip-container">
                <p className="coin-result-text">Tossing the coin...</p>
            </div>
        );
    }

    const coinClass = `coin-flipper ${result === 'tails' ? 'flip-to-tails' : 'flip-to-heads'}`;
    
    return (
        <div className="coin-flip-container">
            <div className="perspective-container">
                <div className={coinClass}>
                    <div className="coin-face coin-heads"><span>HEADS</span></div>
                    <div className="coin-face coin-tails"><span>TAILS</span></div>
                </div>
            </div>
            {/* The result text fades in after the coin has landed. */}
            <p className="coin-result-text" style={{ animation: 'fade-in 0.5s 3s forwards', opacity: 0 }}>
                It's {result}!
            </p>
        </div>
    );
};


// --- MAIN APP COMPONENT ---
const App = () => {
  const [phase, setPhase] = useState<GamePhase>('SETUP');
  const [playerName, setPlayerName] =useState('');
  const [human, setHuman] = useState<PlayerState>({ name: '', hand: [], sideCards: [], usedJokers: [], coins: INITIAL_COINS });
  const [ai, setAI] = useState<PlayerState>({ name: AI_PROFILES[0].name, hand: [], sideCards: [], usedJokers: [], coins: INITIAL_COINS });
  const [centerCards, setCenterCards] = useState<CenterCard[]>([]);
  const [deck, setDeck] = useState<Card[]>([]);
  const [discardPile, setDiscardPile] = useState<Card[]>([]);
  const [isShuffling, setIsShuffling] = useState(false);
  const [pot, setPot] = useState(0);
  
  const [messageQueue, setMessageQueue] = useState<string[]>([]);
  const [currentMessage, setCurrentMessage] = useState('Welcome to Aced. Enter your name.');
  const [isTyping, setIsTyping] = useState(false);

  const [currentBet, setCurrentBet] = useState(0);
  const [playerContribution, setPlayerContribution] = useState({ human: 0, ai: 0 });
  const [diceRoll1Winner, setDiceRoll1Winner] = useState<'human' | 'ai' | null>(null);
  const [diceRoll1Loser, setDiceRoll1Loser] = useState<'human' | 'ai' | null>(null);
  const [diceRoll2Winner, setDiceRoll2Winner] = useState<'human' | 'ai' | null>(null);
  const [diceRoll2Loser, setDiceRoll2Loser] = useState<'human' | 'ai' | null>(null);
  const [coinTossWinner, setCoinTossWinner] = useState<'human' | 'ai' | null>(null);
  const [showCoinTossModal, setShowCoinTossModal] = useState(false);
  const [isRolling, setIsRolling] = useState(false);
  const [diceResult, setDiceResult] = useState<number | null>(null);
  const [currentPlayerForDiceRoll, setCurrentPlayerForDiceRoll] = useState<'human' | 'ai' | null>(null);
  const [jokerToUse, setJokerToUse] = useState<Card | null>(null);
  const [playerToAct, setPlayerToAct] = useState<'human' | 'ai' | null>(null);
  const [hasRoundBeenOpened, setHasRoundBeenOpened] = useState(false);
  const [showdownState, setShowdownState] = useState<ShowdownState>({ step: 'idle', humanCards: [], aiCards: [], finalCardId: null });
  const [isCleaningUp, setIsCleaningUp] = useState(false);
  const [gameWinnerName, setGameWinnerName] = useState<string | null>(null);
  const [isFirstRound, setIsFirstRound] = useState(true);
  const [nextRoundFirstRoller, setNextRoundFirstRoller] = useState<'human' | 'ai' | null>(null);
  const [gameCount, setGameCount] = useState(0);
  const [roundCount, setRoundCount] = useState(0);
  const [winnings, setWinnings] = useState<{ show: boolean, winner: 'human' | 'ai' | null, amount: number }>({ show: false, winner: null, amount: 0 });
  const [dragState, setDragState] = useState<DragState>({ isActive: false, amount: 0, cursorX: 0, cursorY: 0 });
  const [isOverPot, setIsOverPot] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null);
  const [justDroppedCardId, setJustDroppedCardId] = useState<string | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [isAiChoosingCard, setIsAiChoosingCard] = useState(false);
  const [aiLogs, setAiLogs] = useState<string[]>([]);
  const [showAiLog, setShowAiLog] = useState(false);
  const [isAiThinking, setIsAiThinking] = useState(false);
  const [playerCoinTossChoice, setPlayerCoinTossChoice] = useState<'heads' | 'tails' | null>(null);

  const queueMessage = useCallback((msg: string) => {
    setMessageQueue(prev => {
        if (prev.length > 0 && prev[prev.length - 1] === msg) return prev;
        if (currentMessage === msg && prev.length === 0) return prev;
        return [...prev, msg];
    });
  }, [currentMessage]);

  const handleTypingComplete = useCallback(() => {
    setTimeout(() => setIsTyping(false), 300);
  }, []);

  const displayedMessage = useTypewriter(currentMessage, 40, handleTypingComplete);
  
  useEffect(() => {
    if (!isTyping && messageQueue.length > 0) {
        setIsTyping(true);
        setCurrentMessage(messageQueue[0]);
        setMessageQueue(prev => prev.slice(1));
    }
  }, [isTyping, messageQueue]);


  const potRef = useRef<HTMLDivElement>(null);
  const isOverPotRef = useRef(false);
  const humanCoinStackRef = useRef<HTMLDivElement>(null);
  const dragAmountRef = useRef(0);

  const communityCards = useMemo(() => centerCards.filter(c => !c.isFaceDown), [centerCards]);

  const addAiLog = useCallback((log: string) => {
    const timestamp = new Date().toLocaleTimeString('en-US', {
        hour: '2-digit', minute: '2-digit', second: '2-digit'
    });
    setAiLogs(prev => [`[${timestamp}] ${log}`, ...prev].slice(0, 100));
  }, []);

  const evaluateHand = useCallback((hand: Card[], community: Card[], usedJokers: Card[] = []) => {
    const playerOwnedCards = [...hand, ...usedJokers];
    if (playerOwnedCards.length === 0) return { score: 0, name: 'No cards', scoringCards: [] };
    const allCards = [...playerOwnedCards, ...community];
    const findCardsByRank = (rank: Rank) => allCards.filter(c => c.rank === rank);

    // Special Rule: A pair of aces is the most powerful combination.
    const aceCount = allCards.filter(c => c.rank === 'ace').length;
    const playerHasAceInHand = playerOwnedCards.some(c => c.rank === 'ace');
    if (aceCount === 2 && playerHasAceInHand) {
      return { score: 10000, name: 'Power Pair: Aces', scoringCards: findCardsByRank('ace') };
    }

    const playerOwnedRanks = new Set(playerOwnedCards.map(c => c.rank).filter((r): r is Rank => r !== 'joker'));
    const rankCounts = allCards.map(c => c.rank).filter((r): r is Rank => r !== 'joker').reduce((acc, rank) => { acc[rank] = (acc[rank] || 0) + 1; return acc; }, {} as Record<string, number>);
    const sets = Object.entries(rankCounts).filter(([rank, count]) => count >= 2 && playerOwnedRanks.has(rank as Rank)).map(([rank, count]) => ({ rank: rank as Rank, count })).sort((a, b) => { if (a.count !== b.count) return b.count - a.count; return RANK_VALUES[b.rank] - RANK_VALUES[a.rank]; });
    
    if (sets.length === 0) { const highCard = [...playerOwnedCards].sort((a, b) => b.value - a.value)[0]; return { score: highCard?.value || 0, name: `High Card: ${getRankName(highCard?.rank)}`, scoringCards: highCard ? [highCard] : [] }; }
    
    const bestSet = sets[0];
    if (bestSet.count >= 3) { const { rank, count } = bestSet; const handNamePrefix: { [key: number]: string } = { 3: 'Three of a Kind', 4: 'Four of a Kind', 5: 'Five of a Kind', 6: 'Six of a Kind', 7: 'Seven of a Kind', }; const scoreMultiplier: { [key: number]: number } = { 3: 300, 4: 700, 5: 1200, 6: 2000, 7: 3000, }; const baseScore = scoreMultiplier[count] || 3000 + (count - 7) * 1000; const namePrefix = handNamePrefix[count] || `${count} of a Kind`; return { name: `${namePrefix}: ${getRankName(rank, true)}`, score: baseScore + RANK_VALUES[rank], scoringCards: findCardsByRank(rank).slice(0, count) }; }
    
    if (bestSet.count === 2) { const numPairs = sets.length; const topPairRank = sets[0].rank; let scoringCards: Card[] = []; sets.forEach(set => scoringCards.push(...findCardsByRank(set.rank))); switch (numPairs) { case 1: return { name: `Pair: ${getRankName(topPairRank, true)}`, score: 100 + RANK_VALUES[topPairRank], scoringCards, }; case 2: return { name: `Two Pair: ${getRankName(sets[0].rank, true)} & ${getRankName(sets[1].rank, true)}`, score: 200 + RANK_VALUES[sets[0].rank] + (RANK_VALUES[sets[1].rank] / 10), scoringCards, }; case 3: return { name: `Three Pair: ${getRankName(topPairRank, true)} High`, score: 250 + RANK_VALUES[topPairRank], scoringCards, }; case 4: return { name: `Four Pair: ${getRankName(topPairRank, true)} High`, score: 280 + RANK_VALUES[topPairRank], scoringCards, }; default: return { name: `${numPairs} Pair`, score: 280 + numPairs + RANK_VALUES[topPairRank], scoringCards, }; } }
    
    const highCard = [...playerOwnedCards].sort((a, b) => b.value - a.value)[0]; return { score: highCard?.value || 0, name: `High Card: ${getRankName(highCard?.rank)}`, scoringCards: highCard ? [highCard] : [] };
  }, []);

  const resetGame = useCallback((isFullReset = false, explicitFirstRoller: 'human' | 'ai' | null = null) => {
    setIsCleaningUp(false);
    setShowdownState({ step: 'idle', humanCards: [], aiCards: [], finalCardId: null });
    setPhase('DEALING');
    setAiLogs([]);

    if (isFullReset) {
        setGameWinnerName(null);
        setDeck([]);
        setDiscardPile([]);
    } else {
        setRoundCount(prev => prev + 1);
        const allUsedCards: Card[] = [
            ...human.hand, ...human.sideCards, ...human.usedJokers,
            ...ai.hand, ...ai.sideCards, ...ai.usedJokers,
            ...centerCards.map(({ isFaceDown, ...rest }) => rest)
        ];
        setDiscardPile(prev => [...prev, ...allUsedCards]);
    }
    
    queueMessage('Preparing next round...');
    
    const currentHumanName = human.name;
    const currentAIName = ai.name;

    setHuman(prev => ({ ...prev, name: currentHumanName, hand: [], sideCards: [], usedJokers: [], coins: (isFullReset ? INITIAL_COINS : prev.coins) - BUY_IN }));
    setAI(prev => ({ ...prev, name: currentAIName, hand: [], sideCards: [], usedJokers: [], coins: (isFullReset ? INITIAL_COINS : prev.coins) - BUY_IN }));
    
    setCenterCards([]);
    setPot(BUY_IN * 2);
    setDiceRoll1Winner(null);
    setDiceRoll1Loser(null);
    setDiceRoll2Winner(null);
    setDiceRoll2Loser(null);
    setDiceResult(null);
    setCurrentBet(0);
    setPlayerToAct(null);
    setHasRoundBeenOpened(false);
    setIsAiThinking(false);
    setIsAiChoosingCard(false);

    const startDealing = (deckToDealFrom: Card[]) => {
        setIsShuffling(true);
        
        for (let i = deckToDealFrom.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [deckToDealFrom[i], deckToDealFrom[j]] = [deckToDealFrom[j], deckToDealFrom[i]]; }
        
        setTimeout(() => {
            setIsShuffling(false); queueMessage('Dealing cards...'); 
            const dealingDeck = [...deckToDealFrom];
            const hSide = dealingDeck.splice(0, 2); const aSide = dealingDeck.splice(0, 2); const hHand = dealingDeck.splice(0, 2); const aHand = dealingDeck.splice(0, 2); const centerDataRaw = dealingDeck.splice(0, 7);
            
            setDeck(dealingDeck); // Set remaining deck immediately

            const dealOrder: Array<{target: 'human-hand' | 'human-side' | 'ai-hand' | 'ai-side' | 'center', card: Card, isFaceDown?: boolean}> = [
                { target: 'human-side', card: hSide[0] }, { target: 'ai-side', card: aSide[0] },
                { target: 'human-side', card: hSide[1] }, { target: 'ai-side', card: aSide[1] },
                { target: 'human-hand', card: hHand[0] }, { target: 'ai-hand', card: aHand[0] },
                { target: 'human-hand', card: hHand[1] }, { target: 'ai-hand', card: aHand[1] },
                 ...centerDataRaw.map((card, i) => ({ target: 'center' as const, card: card, isFaceDown: i >= 3 }))
            ];
            
            dealOrder.forEach((deal, index) => {
                const dealDelay = index * 120;
                const cardWithMeta = { ...deal.card, isDealing: true, dealDelay };

                setTimeout(() => {
                    switch (deal.target) {
                        case 'human-hand': setHuman(p => ({ ...p, hand: [...p.hand, cardWithMeta] })); break;
                        case 'human-side': setHuman(p => ({ ...p, sideCards: [...p.sideCards, cardWithMeta] })); break;
                        case 'ai-hand': setAI(p => ({ ...p, hand: [...p.hand, cardWithMeta] })); break;
                        case 'ai-side': setAI(p => ({ ...p, sideCards: [...p.sideCards, cardWithMeta] })); break;
                        case 'center': setCenterCards(c => [...c, { ...cardWithMeta, isFaceDown: deal.isFaceDown! }]); break;
                    }
                }, dealDelay);
            });
            
            const totalDealTime = dealOrder.length * 120 + 500;
            setTimeout(() => {
                let firstRoller: 'human' | 'ai';
                if (explicitFirstRoller) {
                    firstRoller = explicitFirstRoller;
                } else {
                    firstRoller = nextRoundFirstRoller!;
                }

                setCurrentPlayerForDiceRoll(firstRoller);
                const firstRollerName = firstRoller === 'human' ? 'You' : ai.name;
                queueMessage(`${isFullReset ? 'First round!' : 'New round.'} ${firstRollerName} will roll first.`);
                setPhase('DICE_ROLL_1');
                
                // Reset dealing flags after animation
                setHuman(p => ({...p, hand: p.hand.map(c => ({...c, isDealing: false})), sideCards: p.sideCards.map(c => ({...c, isDealing: false}))}));
                setAI(p => ({...p, hand: p.hand.map(c => ({...c, isDealing: false})), sideCards: p.sideCards.map(c => ({...c, isDealing: false}))}));
                setCenterCards(c => c.map(card => ({...card, isDealing: false})));

            }, totalDealTime + 800);
        }, 3000); // Shuffle animation duration
    };

    if (isFullReset) {
        startDealing(createDeck());
    } else {
        if (deck.length < 15) {
            queueMessage('Deck is low, shuffling discard pile...');
            const newDeckFromDiscards = [...deck, ...discardPile];
            setDiscardPile([]);
            setTimeout(() => startDealing(newDeckFromDiscards), 1000);
        } else {
            startDealing([...deck]);
        }
    }
  }, [nextRoundFirstRoller, human.name, human.hand, human.sideCards, human.usedJokers, ai.name, ai.hand, ai.sideCards, ai.usedJokers, centerCards, deck, discardPile, queueMessage]);


  const proceedToNextStage = useCallback(() => {
    if (communityCards.length < 7) {
      setCurrentBet(0);
      setPlayerContribution({ human: 0, ai: 0 });
      setPlayerToAct(null);
      setPhase('SIDE_CARD_CHOICE_LOSER_1');
    } else {
      setPlayerToAct(null);
      setPhase('SHOWDOWN');
    }
  }, [communityCards.length]);

  const endRound = (winner: 'human' | 'ai' | 'tie', reason: string) => {
    queueMessage(reason);
    setPhase('ROUND_OVER');

    if (winner !== 'tie') {
        setWinnings({ show: true, winner: winner, amount: pot });
    }

    const potToDistribute = pot;
    setPot(0);

    setTimeout(() => {
        let finalHumanCoins = human.coins;
        let finalAICoins = ai.coins;

        if (winner === 'human') { finalHumanCoins += potToDistribute; } 
        else if (winner === 'ai') { finalAICoins += potToDistribute; } 
        else {
            finalHumanCoins += Math.floor(potToDistribute / 2);
            finalAICoins += Math.ceil(potToDistribute / 2);
        }

        setHuman(h => ({ ...h, coins: finalHumanCoins }));
        setAI(a => ({ ...a, coins: finalAICoins }));
        setWinnings({ show: false, winner: null, amount: 0 }); // Hide animation
        setIsFirstRound(false);

        let nextRoller: 'human' | 'ai';
        if (winner === 'human' || winner === 'ai') {
            const loser = winner === 'human' ? 'ai' : 'human';
            nextRoller = loser;
        } else {
            // In a tie, the player who lost the initial coin toss goes first.
            const coinTossLoser = coinTossWinner === 'human' ? 'ai' : 'human';
            nextRoller = coinTossLoser!;
        }
        setNextRoundFirstRoller(nextRoller);

        if (finalHumanCoins < BUY_IN || finalAICoins < BUY_IN) {
            const winnerPlayer = finalHumanCoins > finalAICoins ? human : ai;
            setGameWinnerName(winnerPlayer.name);
            const gameOverMessage = winnerPlayer.name === human.name ? `${ai.name} is out of coins. You are the champion!` : `You're out of coins. ${ai.name} wins the game!`;
            queueMessage(gameOverMessage);
            setPhase('GAME_OVER_SCREEN');
            return;
        }

        setTimeout(() => {
            queueMessage('Collecting cards for the next round...');
            setIsCleaningUp(true);
            setTimeout(() => resetGame(false, nextRoller), 1200);
        }, 3000);

    }, 2000); // Duration of winnings animation
  };

  const aiBettingAction = useCallback(() => {
    addAiLog("--- AI Betting Turn ---");
    const aiHandValue = evaluateHand(ai.hand, communityCards, ai.usedJokers);
    const betToCall = currentBet - playerContribution.ai;
    const canCheck = currentBet === 0 || betToCall <= 0;

    addAiLog(`STATE: Hand=${aiHandValue.name} (Score: ${aiHandValue.score.toFixed(0)})`);
    addAiLog(`STATE: Pot=${pot}, CurrentBet=${currentBet}, ToCall=${betToCall}, MyCoins=${ai.coins.toFixed(0)}`);
    
    setTimeout(() => {
        const betThreshold = 100; // Pair
        const raiseThreshold = 300; // 3 of a kind
        const bluffChance = 0.1;
        const doBluff = Math.random() < bluffChance;
        if (doBluff) addAiLog("INFO: Considering a bluff.");

        // Case 1: AI can check or bet
        if (canCheck) {
            if (hasRoundBeenOpened) { // Human checked, AI can check back
                addAiLog(`ACTION: Check. Reason: Responding to player's check.`);
                queueMessage(`${ai.name} checks.`);
                proceedToNextStage();
            } else { // AI is opening the round
                const wantsToBet = aiHandValue.score > betThreshold || doBluff;
                if (wantsToBet && ai.coins > 0) {
                    const betSizeMultiplier = doBluff ? 0.4 : (aiHandValue.score > raiseThreshold ? 0.75 : 0.5);
                    const desiredBet = Math.max(MINIMUM_BET, Math.floor(pot * betSizeMultiplier));
                    const finalBetAmount = Math.max(0, Math.round(Math.min(ai.coins, desiredBet) / 5) * 5);

                    if (finalBetAmount > 0) {
                        addAiLog(`ACTION: Bet ${finalBetAmount}. Reason: ${doBluff ? `Bluffing` : `Value Bet on a check`}.`);
                        setAI(a => ({ ...a, coins: a.coins - finalBetAmount }));
                        setPot(p => p + finalBetAmount);
                        setCurrentBet(finalBetAmount);
                        setPlayerContribution(c => ({...c, ai: finalBetAmount}));
                        queueMessage(`${ai.name} bets ${finalBetAmount}. Your turn.`);
                        setHasRoundBeenOpened(true);
                        setPlayerToAct('human');
                    } else {
                         addAiLog(`ACTION: Check. Reason: Wanted to bet, but calculated amount was 0.`);
                        queueMessage(`${ai.name} checks.`);
                        setHasRoundBeenOpened(true);
                        setPlayerToAct('human');
                    }
                } else {
                    addAiLog(`ACTION: Check. Reason: Opening check. Hand score ${aiHandValue.score.toFixed(0)} < threshold ${betThreshold} and not bluffing.`);
                    queueMessage(`${ai.name} checks.`);
                    setHasRoundBeenOpened(true);
                    setPlayerToAct('human');
                }
            }
        } else { // Case 2: AI must respond to a player's bet
            const isBadHand = aiHandValue.score < betThreshold;
            const isLargeBet = betToCall > ai.coins * 0.4;
            
            // FOLD LOGIC
            if (isBadHand && isLargeBet && !doBluff) {
                addAiLog(`ACTION: Fold. Reason: Bad hand (score ${aiHandValue.score.toFixed(0)}) vs large bet (${betToCall}).`);
                endRound('human', `${ai.name} folded.`);
                setIsAiThinking(false);
                return;
            }

            const wantsToRaise = aiHandValue.score > raiseThreshold;
            const canAffordToCall = ai.coins >= betToCall;

            // RAISE LOGIC
            const canConsiderRaise = (wantsToRaise || (doBluff && !isLargeBet)) && canAffordToCall;
            if (canConsiderRaise) {
                const raiseSizeMultiplier = wantsToRaise ? 3 : 2; 
                const desiredNewTotalBet = currentBet * raiseSizeMultiplier;
                const amountToCommit = desiredNewTotalBet - playerContribution.ai;

                if (amountToCommit > betToCall && amountToCommit <= ai.coins) {
                    const finalCommitAmount = Math.round(amountToCommit / 5) * 5;
                    const finalNewTotalBet = playerContribution.ai + finalCommitAmount;
                    
                    if (finalCommitAmount > betToCall) {
                        const raiseAmount = finalCommitAmount - betToCall;
                        addAiLog(`ACTION: Raise. To: ${finalNewTotalBet}. (Raise of ${raiseAmount}). Reason: ${wantsToRaise ? 'Strong Hand' : 'Bluff'}.`);
                        setAI(a => ({ ...a, coins: a.coins - finalCommitAmount }));
                        setPot(p => p + finalCommitAmount);
setCurrentBet(finalNewTotalBet);
                        setPlayerContribution(c => ({...c, ai: finalNewTotalBet}));
                        queueMessage(`${ai.name} raises to ${finalNewTotalBet}. Your turn.`);
                        setPlayerToAct('human');
                        setIsAiThinking(false); 
                        return;
                    }
                }
            }

            // CALL LOGIC (default action if not folding or raising)
            const amountToCall = Math.min(ai.coins, betToCall);
            if (amountToCall <= 0) {
                 addAiLog(`INFO: Nothing to call. Proceeding.`);
                 proceedToNextStage();
                 setIsAiThinking(false);
                 return;
            }
            addAiLog(`ACTION: Call. Amount: ${amountToCall}.`);
            setAI(a => ({ ...a, coins: a.coins - amountToCall }));
            setPot(p => p + amountToCall);
            setPlayerContribution(c => ({...c, ai: c.ai + amountToCall}));
            queueMessage(`${ai.name} calls ${amountToCall}.`);
            proceedToNextStage();
        }
        setIsAiThinking(false);
    }, 2000);
  }, [ai, communityCards, currentBet, playerContribution, evaluateHand, endRound, proceedToNextStage, pot, addAiLog, hasRoundBeenOpened, queueMessage]);
  
  const handleShowdown = useCallback(() => {
    if (showdownState.step !== 'idle') return; queueMessage('Showdown! Revealing hands...');
    setShowdownState(prev => ({ ...prev, step: 'reveal-ai' }));
    setTimeout(() => {
      const hHand = evaluateHand(human.hand, communityCards, human.usedJokers);
      setShowdownState(prev => ({ ...prev, step: 'highlight-human', humanCards: hHand.scoringCards.map(c => c.id) })); queueMessage(`You have: ${hHand.name}`);
      setTimeout(() => {
        const aHand = evaluateHand(ai.hand, communityCards, ai.usedJokers);
        setShowdownState(prev => ({ ...prev, step: 'highlight-ai', aiCards: aHand.scoringCards.map(c => c.id) })); queueMessage(`${ai.name} has: ${aHand.name}`);
        setTimeout(() => {
          setShowdownState(prev => ({ ...prev, step: 'pre-final-reveal', humanCards:[], aiCards:[] })); queueMessage(`Revealing final card for the dice roll loser...`);
          setTimeout(() => {
            const loser = diceRoll2Loser;
            const resolveRound = (humanHand: Card[], aiHand: Card[]) => {
                const hHandFinal = evaluateHand(humanHand, communityCards, human.usedJokers); const aHandFinal = evaluateHand(aiHand, communityCards, ai.usedJokers);
                let winner: 'human' | 'ai' | 'tie' = 'tie';
                if (hHandFinal.score > aHandFinal.score) winner = 'human'; else if (aHandFinal.score > hHandFinal.score) winner = 'ai';
                const humanScoreText = `${hHandFinal.name}`; const aiScoreText = `${aHandFinal.name}`;
                let reason;
                if (winner === 'tie') { reason = `It's a tie! Both players have ${hHandFinal.name}. The pot is split.`; }
                else if (winner === 'human') { reason = `You win with ${humanScoreText} against ${aiScoreText}.`; }
                else { reason = `${ai.name} wins with ${aiScoreText} against ${humanScoreText}.`; }
                endRound(winner, reason);
            };
            if (!loser) { queueMessage("No loser for the second roll. Resolving hands."); resolveRound(human.hand, ai.hand); return; }
            const finalCard = loser === 'human' ? human.sideCards[0] : ai.sideCards[0];
            if (!finalCard) { queueMessage(`${loser === 'human' ? 'You have' : `${ai.name} has`} no side cards left to take. Resolving hands.`); resolveRound(human.hand, ai.hand); return; }
            setShowdownState(prev => ({ ...prev, step: 'final-reveal', finalCardId: finalCard.id }));
            let finalHumanHand = [...human.hand]; let finalAIHand = [...ai.hand];
            const finalCardName = `${getRankName(finalCard.rank)}${getSuitSymbol(finalCard.suit)}`;
            if (loser === 'human') { finalHumanHand.push(finalCard); setHuman(h => ({ ...h, hand: [...h.hand, finalCard], sideCards: h.sideCards.filter(c => c.id !== finalCard.id) })); }
            else { finalAIHand.push(finalCard); setAI(a => ({ ...a, hand: [...a.hand, finalCard], sideCards: a.sideCards.filter(c => c.id !== finalCard.id) })); }
            const loserName = loser === 'human' ? 'Your' : `${ai.name}'s`;
            queueMessage(`${loserName} final card is the ${finalCardName}!`);
            setTimeout(() => { setShowdownState(prev => ({ ...prev, step: 'finished' })); resolveRound(finalHumanHand, finalAIHand); }, 3000);
          }, 2500);
        }, 3500);
      }, 3500);
    }, 1500);
  }, [showdownState.step, human, ai, communityCards, diceRoll2Loser, evaluateHand, endRound, queueMessage]);

  const handleAITurn = useCallback(() => {
      // This function is now a synchronous decision maker
      const aiHandValue = evaluateHand(ai.hand, communityCards, ai.usedJokers);
      const aiJoker = ai.hand.find(c => c.rank === 'joker');
      
      const stealableSide = human.sideCards.map((card, index) => ({ card, source: 'side' as const, index }));
      const stealableHand = human.hand.map((card, index) => ({ card, source: 'hand' as const, index }));
      const stealablePlayerCardsMeta = [...stealableSide, ...stealableHand];

      addAiLog(`${ai.name} is considering using a Joker. Hand score is ${aiHandValue.score.toFixed(0)}.`);
      if (aiJoker && aiHandValue.score < 110 && stealablePlayerCardsMeta.length > 0) {
          addAiLog(`Joker deemed worthwhile. Stealing a card from player.`);
          queueMessage(`${ai.name} uses a Joker to steal a card!`);
          
          const targetMeta = stealablePlayerCardsMeta[Math.floor(Math.random() * stealablePlayerCardsMeta.length)];
          const { card: stolenCard, source, index } = targetMeta;
          addAiLog(`Stole a card from player's ${source}.`);

          if (source === 'side') {
              setHuman(prev => {
                  const newSideCards = [...prev.sideCards];
                  newSideCards.splice(index, 1);
                  return { ...prev, sideCards: newSideCards };
              });
          } else { // 'hand'
              setHuman(prev => {
                  const newHand = [...prev.hand];
                  newHand.splice(index, 1);
                  return { ...prev, hand: newHand };
              });
          }
          
          setAI(prev => ({
              ...prev,
              hand: [...prev.hand.filter(c => c.id !== aiJoker.id), stolenCard],
              usedJokers: [...prev.usedJokers, aiJoker]
          }));

          setTimeout(() => aiBettingAction(), 2000); // Bet after a delay
      } else {
        addAiLog(`Joker use not optimal or no Joker available. Proceeding to normal bet.`);
        aiBettingAction(); // Bet immediately
      }
  }, [ai, human.hand, human.sideCards, communityCards, evaluateHand, aiBettingAction, addAiLog, queueMessage]);

  const aiChoosesSideCard = useCallback(() => {
    if (isAiChoosingCard) return; // Prevent re-entry if already choosing
    setIsAiChoosingCard(true);

    setTimeout(() => {
      setAI(prev => { 
          if (prev.sideCards.length === 0) {
            addAiLog(`Tried to choose a side card, but there are none.`);
            return prev;
          }
          addAiLog(`${ai.name} is choosing a side card. Available: ${prev.sideCards.length}.`);
          const cardToTake = prev.sideCards[0]; 
          addAiLog(`Choosing first available card: ${getRankName(cardToTake.rank)} of ${getSuitSymbol(cardToTake.suit)}.`);
          const remainingCards = prev.sideCards.slice(1); 
          return { ...prev, hand: [...prev.hand, cardToTake], sideCards: remainingCards }; 
        });
      queueMessage(`${ai.name} has picked a card.`);
      if (phase === 'SIDE_CARD_CHOICE_WINNER_1') { 
          setPhase('BETTING_1'); 
          setPlayerToAct('ai'); 
          setHasRoundBeenOpened(false);
          setCurrentBet(0);
          setPlayerContribution({ human: 0, ai: 0 }); 
          queueMessage(`${ai.name} starts the betting.`);
          handleAITurn();
        }
      else if (phase === 'SIDE_CARD_CHOICE_LOSER_1') { 
          setPhase('REVEAL_CENTER'); 
          setIsAiThinking(false); // Unlock, no further AI action
      }
      else if (phase === 'SIDE_CARD_CHOICE_WINNER_2') { 
          setPhase('BETTING_2'); 
          setPlayerToAct('ai'); 
          setHasRoundBeenOpened(false);
          setCurrentBet(0);
          setPlayerContribution({ human: 0, ai: 0 }); 
          queueMessage(`${ai.name} starts the final betting round.`);
          handleAITurn();
        }
        setIsAiChoosingCard(false); // Release the local lock
    }, 2000);
  }, [phase, ai.name, isAiChoosingCard, addAiLog, handleAITurn, queueMessage]);

  useEffect(() => {
    if (phase === 'SETUP' || phase === 'DEALING' || isAiThinking) return;

    const isBettingPhase = phase === 'BETTING_1' || phase === 'BETTING_2';
    if (isBettingPhase && playerToAct === 'ai') { 
        setIsAiThinking(true);
        handleAITurn(); 
        return; 
    }
    
    if (phase === 'SHOWDOWN') { handleShowdown(); }
    else if (phase === 'SIDE_CARD_CHOICE_WINNER_1') { 
        const winner = diceRoll1Winner; 
        if (!winner) return; 
        if (winner === 'ai') {
            queueMessage(`${ai.name} won the roll and is choosing a card...`);
            setIsAiThinking(true);
            aiChoosesSideCard(); 
        } else {
            queueMessage(`You won the roll! Pick a side card.`);
        }
    }
    else if (phase === 'SIDE_CARD_CHOICE_LOSER_1') { 
        const loser = diceRoll1Winner === 'human' ? 'ai' : 'human'; 
        if (loser === 'ai') {
            queueMessage(`Now it's ${ai.name}'s turn to pick a card...`);
            setIsAiThinking(true);
            aiChoosesSideCard();
        } else {
            queueMessage(`Now it's your turn to pick a card.`); 
        }
    }
    else if (phase === 'SIDE_CARD_CHOICE_WINNER_2') { 
        const winner = diceRoll2Winner; 
        if (!winner) return; 
        const winnerPlayerState = winner === 'human' ? human : ai;
        if (winnerPlayerState.sideCards.length === 0) { 
            queueMessage(`${winner === 'human' ? 'You have' : `${ai.name} has`} no side cards. Skipping to showdown.`); 
            setTimeout(() => setPhase('SHOWDOWN'), 2500); 
        }
        else { 
            if (winner === 'ai') {
                queueMessage(`${ai.name} won the second roll and is choosing a final card...`);
                setIsAiThinking(true);
                aiChoosesSideCard();
            } else {
                queueMessage(`You won the second roll! Pick your final card.`);
            }
        } 
    }
  }, [phase, diceRoll1Winner, diceRoll2Winner, playerToAct, aiChoosesSideCard, handleAITurn, handleShowdown, human, ai, isAiThinking, queueMessage]);
  
  const handleDiceRoll = useCallback(() => {
    if (isRolling || !currentPlayerForDiceRoll) return;
    setDiceResult(null); setIsRolling(true);
    if (currentPlayerForDiceRoll === 'ai') {
        addAiLog(`${ai.name} is rolling the dice...`);
    }
    const roll = Math.floor(Math.random() * 4) + 1;
    setTimeout(() => {
        setIsRolling(false); setDiceResult(roll);
        if (currentPlayerForDiceRoll === 'ai') {
            addAiLog(`${ai.name} rolled a ${roll}.`);
        }
        setTimeout(() => {
            const winnerName = (name: 'human' | 'ai') => name === 'human' ? 'You' : ai.name;
            if (roll === 1) {
                const winner = currentPlayerForDiceRoll; const loser = winner === 'human' ? 'ai' : 'human';
                if (phase === 'DICE_ROLL_1') {
                    setDiceRoll1Winner(winner);
                    setDiceRoll1Loser(loser);
                    queueMessage(`${winnerName(winner)} won the roll!`);
                    setPhase('SIDE_CARD_CHOICE_WINNER_1');
                } else {
                    setDiceRoll2Winner(winner);
                    setDiceRoll2Loser(loser);
                    queueMessage(`${winnerName(winner)} won the second roll!`);
                    setPhase('SIDE_CARD_CHOICE_WINNER_2');
                }
            } else {
                const nextRoller = currentPlayerForDiceRoll === 'human' ? 'ai' : 'human';
                const currentRollerNameText = winnerName(currentPlayerForDiceRoll);
                const nextRollerNameText = winnerName(nextRoller);
                const possessiveNext = nextRollerNameText === 'You' ? 'your' : `${nextRollerNameText}'s`;

                queueMessage(`${currentRollerNameText} rolled a ${roll}. Now it's ${possessiveNext} turn.`);
                setTimeout(() => { setDiceResult(null); setCurrentPlayerForDiceRoll(nextRoller); }, 1500); 
            }
            if(currentPlayerForDiceRoll === 'ai') {
              setIsAiThinking(false); // Unlock after AI dice roll sequence
            }
        }, 1000);
    }, 2500);
  }, [isRolling, currentPlayerForDiceRoll, phase, ai.name, addAiLog, queueMessage]);

  useEffect(() => {
    if (currentPlayerForDiceRoll === 'ai' && (phase === 'DICE_ROLL_1' || phase === 'DICE_ROLL_2') && !isRolling && diceResult === null && !isAiThinking) {
      setIsAiThinking(true);
      queueMessage(`${ai.name} is rolling...`); 
      setTimeout(handleDiceRoll, 2000);
    }
  }, [currentPlayerForDiceRoll, phase, isRolling, handleDiceRoll, diceResult, ai.name, isAiThinking, queueMessage]);

  const handleStartGame = () => {
      if (playerName.trim() === '') {
          setCurrentMessage("Please enter a name to begin.");
          return;
      }
      const newOpponent = AI_PROFILES[Math.floor(Math.random() * AI_PROFILES.length)];

      setGameCount(prev => prev + 1);
      setRoundCount(1);
      setIsFirstRound(true);
      setNextRoundFirstRoller(null);
      setCoinTossWinner(null);
      setPlayerCoinTossChoice(null);
      setHuman(h => ({ ...h, name: playerName.trim(), coins: INITIAL_COINS }));
      setAI(a => ({ ...a, name: newOpponent.name, coins: INITIAL_COINS }));
      
      setPhase('COIN_TOSS');
      queueMessage('A new challenger appears. Call the coin toss.');
      setShowCoinTossModal(true);
  };

  const handleSideCardChoice = (cardIndex: number) => {
    const isValidPhase = phase === 'SIDE_CARD_CHOICE_WINNER_1' || phase === 'SIDE_CARD_CHOICE_LOSER_1' || phase === 'SIDE_CARD_CHOICE_WINNER_2'; if (!isValidPhase) return;
    const isMyTurn = (phase === 'SIDE_CARD_CHOICE_WINNER_1' && diceRoll1Winner === 'human') || (phase === 'SIDE_CARD_CHOICE_LOSER_1' && diceRoll1Winner === 'ai') || (phase === 'SIDE_CARD_CHOICE_WINNER_2' && diceRoll2Winner === 'human');
    if (!isMyTurn) return;
    setHuman(prev => { const cardToTake = prev.sideCards[cardIndex]; const remainingCards = prev.sideCards.filter((_, i) => i !== cardIndex); return { ...prev, hand: [...prev.hand, cardToTake], sideCards: remainingCards }; });
    queueMessage("You took a card from your side.");
    if (phase === 'SIDE_CARD_CHOICE_WINNER_1') { 
        setPhase('BETTING_1'); 
        setPlayerToAct('human'); 
        setHasRoundBeenOpened(false);
        queueMessage("You start the betting."); 
        setPlayerContribution({ human: 0, ai: 0 });
        setCurrentBet(0);
    }
    else if (phase === 'SIDE_CARD_CHOICE_LOSER_1') { setPhase('REVEAL_CENTER'); }
    else if (phase === 'SIDE_CARD_CHOICE_WINNER_2') { 
        setPhase('BETTING_2'); 
        setPlayerToAct('human'); 
        setHasRoundBeenOpened(false);
        queueMessage("This is the final betting round. You lead.");
        setPlayerContribution({ human: 0, ai: 0 });
        setCurrentBet(0);
    }
  };

  const placeBet = (amount: number, isRaise: boolean) => {
      if (isRaise) {
          const amountToCall = currentBet - playerContribution.human;
          const totalPlayerAmount = amountToCall + amount;
          if (totalPlayerAmount > human.coins) {
              queueMessage("Not enough coins to raise.");
              return;
          }
          const newTotalBet = currentBet + amount;
          setHuman(p => ({...p, coins: p.coins - totalPlayerAmount})); 
          setPot(p => p + totalPlayerAmount); 
          setCurrentBet(newTotalBet);
          setPlayerContribution(c => ({ ...c, human: newTotalBet }));
          queueMessage(`You raise by ${amount} to ${newTotalBet}. It's ${ai.name}'s turn.`); 
          setPlayerToAct('ai');
      } else {
          if (amount > human.coins) {
              queueMessage("Not enough coins to bet.");
              return;
          }
          setHuman(p => ({...p, coins: p.coins - amount})); 
          setPot(p => p + amount); 
          setCurrentBet(amount);
          setPlayerContribution(c => ({ ...c, human: amount }));
          queueMessage(`You bet ${amount}. It's ${ai.name}'s turn.`); 
          setHasRoundBeenOpened(true);
          setPlayerToAct('ai');
      }
  };
  const handlePlayerCheck = () => { 
      queueMessage("You check.");
      if (hasRoundBeenOpened) {
          proceedToNextStage();
      } else {
          setHasRoundBeenOpened(true);
          setPlayerToAct('ai');
      }
  };
  const handlePlayerCall = () => {
    const amountToCall = currentBet - playerContribution.human;
    const callAmount = Math.min(human.coins, amountToCall);

    setHuman(p => ({...p, coins: p.coins - callAmount}));
    setPot(p => p + callAmount);
    setPlayerContribution(c => ({...c, human: c.human + callAmount}));
    queueMessage(`You call ${callAmount}.`);
    proceedToNextStage();
  };
  const handlePlayerFold = () => { endRound('ai', 'You folded.'); };
  
  useEffect(() => {
    if (phase === 'REVEAL_CENTER') {
      queueMessage("Revealing the community cards...");
      const cardsToRevealIndices = centerCards.map((_, i) => i).filter(i => centerCards[i].isFaceDown);
      cardsToRevealIndices.forEach((cardIndex, revealOrder) => { setTimeout(() => { setCenterCards(prev => prev.map((c, i) => i === cardIndex ? {...c, isFaceDown: false} : c)); }, (revealOrder + 1) * 800); });
      setTimeout(() => {
        setDiceResult(null);
        const firstRoller = diceRoll1Loser;
        setCurrentPlayerForDiceRoll(firstRoller);
        const rollerName = firstRoller === 'human' ? "your" : `${ai.name}'s`;
        queueMessage(`The cards are revealed. It's ${rollerName} turn to roll.`);
        setPhase('DICE_ROLL_2');
      }, (cardsToRevealIndices.length + 1) * 800);
    }
  }, [phase, centerCards, diceRoll1Loser, ai.name, queueMessage]);

  const handleUseJoker = (card: Card) => { setJokerToUse(card); setPhase('JOKER_STEAL'); queueMessage(`Joker activated! Steal a card from ${ai.name}.`); };
  
  const handleStealCard = (type: 'side' | 'hand', targetCardIndex: number) => {
      if (phase !== 'JOKER_STEAL' || !jokerToUse) return;
      let stolenCard: Card | undefined;
      if (type === 'side') { stolenCard = ai.sideCards[targetCardIndex]; if (!stolenCard) return; setAI(prev => ({ ...prev, sideCards: prev.sideCards.filter((_, i) => i !== targetCardIndex) })); }
      else { stolenCard = ai.hand[targetCardIndex]; if (!stolenCard) return; setAI(prev => ({ ...prev, hand: prev.hand.filter((_, i) => i !== targetCardIndex) })); }
      setHuman(prev => ({ ...prev, hand: [...prev.hand.filter(c => c.id !== jokerToUse.id), stolenCard!], usedJokers: [...prev.usedJokers, jokerToUse] }));
      setJokerToUse(null); 
      const previousPhase = communityCards.length < 7 ? 'BETTING_1' : 'BETTING_2';
      setPhase(previousPhase); 
      queueMessage(`You stole a card from ${ai.name}'s ${type}. It's still your turn to act.`);
  };

  const handleCoinDragStart = (e: React.MouseEvent) => {
    const playerTurnToBet = (phase === 'BETTING_1' || phase === 'BETTING_2') && playerToAct === 'human';
    if (!playerTurnToBet || dragState.isActive) return;

    e.preventDefault();
    
    const amountToCall = currentBet - playerContribution.human;
    const initialAmount = currentBet > 0 ? amountToCall : MINIMUM_BET;
    
    if (human.coins < (currentBet > 0 ? amountToCall : MINIMUM_BET)) {
        queueMessage(`You don't have enough coins to call or bet.`);
        return;
    }
    
    dragAmountRef.current = initialAmount > 0 ? initialAmount : MINIMUM_BET;
    setDragState({ isActive: true, amount: initialAmount > 0 ? initialAmount : MINIMUM_BET, cursorX: e.clientX, cursorY: e.clientY });

    const handleMouseMove = (ev: MouseEvent) => {
        setDragState(prev => {
            if (!prev.isActive) return prev;
            const potEl = potRef.current;
            if (potEl) {
                const rect = potEl.getBoundingClientRect();
                const over = ev.clientX >= rect.left && ev.clientX <= rect.right && ev.clientY >= rect.top && ev.clientY <= rect.bottom;
                isOverPotRef.current = over;
                setIsOverPot(over);
            }
            return { ...prev, cursorX: ev.clientX, cursorY: ev.clientY };
        });
    };

    const handleWheelScroll = (ev: WheelEvent) => {
        ev.preventDefault();
        setDragState(prev => {
            if (!prev.isActive) return prev;
            const change = ev.deltaY < 0 ? 5 : -5;
            const newAmount = prev.amount + change;

            const minAmount = currentBet > 0 ? amountToCall : MINIMUM_BET;
            const maxAmount = human.coins + playerContribution.human - (currentBet > 0 ? amountToCall : 0);

            const clampedAmount = Math.max(minAmount, Math.min(maxAmount, newAmount));
            const snappedAmount = Math.round(clampedAmount / 5) * 5;
            const finalAmount = Math.max(minAmount, snappedAmount);
            
            dragAmountRef.current = finalAmount;

            return { ...prev, amount: finalAmount };
        });
    };

    const handleMouseUp = () => {
        window.removeEventListener('mousemove', handleMouseMove);
        window.removeEventListener('wheel', handleWheelScroll);
        window.removeEventListener('mouseup', handleMouseUp);

        const droppedAmount = dragAmountRef.current;
        const amountToCallOnDrop = currentBet - playerContribution.human;
        setDragState({ isActive: false, amount: 0, cursorX: 0, cursorY: 0 });

        if (isOverPotRef.current && droppedAmount > 0) {
            if (currentBet > 0) { // Must Call or Raise
                if (droppedAmount === amountToCallOnDrop) {
                    handlePlayerCall();
                } else if (droppedAmount > amountToCallOnDrop) { // Raise
                    placeBet(droppedAmount - amountToCallOnDrop, true);
                } else {
                    queueMessage(`Amount too low. You must bet at least ${amountToCallOnDrop} to call.`);
                }
            } else { // Can Check or Bet
                if (droppedAmount >= MINIMUM_BET) {
                    placeBet(droppedAmount, false);
                } else {
                    queueMessage(`Minimum opening bet is ${MINIMUM_BET}.`);
                }
            }
        }

        setIsOverPot(false);
        isOverPotRef.current = false;
        dragAmountRef.current = 0;
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('wheel', handleWheelScroll, { passive: false });
    window.addEventListener('mouseup', handleMouseUp);
};
  
  const handleCardDragStart = (e: React.DragEvent, cardId: string) => {
      setDraggedCardId(cardId);
      e.dataTransfer.effectAllowed = 'move';
      // Use a timeout to allow the DOM to update before applying the class
      setTimeout(() => {
        document.body.classList.add('dragging-card');
      }, 0);
  };

  const handleCardDragOver = (e: React.DragEvent, cardIndex: number) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';

      if (draggedCardId) {
          const target = e.currentTarget as HTMLDivElement;
          const rect = target.getBoundingClientRect();
          const midpoint = rect.left + rect.width / 2;
          
          let newDropIndex = e.clientX < midpoint ? cardIndex : cardIndex + 1;

          if (newDropIndex !== dropIndex) {
              setDropIndex(newDropIndex);
          }
      }
  };
  
  const handleHandDragLeave = (e: React.DragEvent) => {
    // Check if we are leaving the hand area entirely
    if ((e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) {
        return;
    }
    setDropIndex(null);
  };

  const handleDropOnHand = (e: React.DragEvent) => {
      e.preventDefault();
      if (!draggedCardId || dropIndex === null) {
          handleDragEnd(); // Reset state if drop is not valid
          return;
      }
      
      setJustDroppedCardId(draggedCardId);

      const newHand = [...human.hand];
      const draggedIdx = newHand.findIndex(c => c.id === draggedCardId);
      if (draggedIdx === -1) return; // Should not happen

      const [draggedItem] = newHand.splice(draggedIdx, 1);
      // Adjust drop index because we removed an element
      const finalDropIndex = draggedIdx < dropIndex ? dropIndex - 1 : dropIndex;
      newHand.splice(finalDropIndex, 0, draggedItem);
      
      setHuman(h => ({ ...h, hand: newHand }));
      handleDragEnd();
  };

  const handleDragEnd = () => {
    // This catches cancelled drags (e.g., hitting Esc or dropping elsewhere)
    setDraggedCardId(null);
    setDropIndex(null);
    document.body.classList.remove('dragging-card');
  };
  
  useEffect(() => {
    if (justDroppedCardId) {
        const timer = setTimeout(() => {
            setJustDroppedCardId(null);
        }, 50);
        return () => clearTimeout(timer);
    }
  }, [justDroppedCardId]);


  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
        document.documentElement.requestFullscreen().catch(err => {
            alert(`Error attempting to enable full-screen mode: ${err.message} (${err.name})`);
        });
        setIsFullscreen(true);
    } else {
        if (document.exitFullscreen) {
            document.exitFullscreen();
            setIsFullscreen(false);
        }
    }
  };
  
  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  const renderPhaseSpecificControls = () => {
      const playerTurnToBet = (phase === 'BETTING_1' || phase === 'BETTING_2') && playerToAct === 'human';
      if (playerTurnToBet) {
          const canCheck = currentBet === 0;
          const amountToCall = currentBet - playerContribution.human;
          if (canCheck) { 
              return <button onClick={handlePlayerCheck}>Check</button>;
          }
          else { 
              return <> 
                  <button onClick={handlePlayerCall} disabled={amountToCall > human.coins}>Call {amountToCall > 0 ? amountToCall : 0}</button>
                  <button onClick={handlePlayerFold}>Fold</button>
              </> 
          }
      } return null;
  };
  
  const isHumanSideCardTargetable = (phase === 'SIDE_CARD_CHOICE_WINNER_1' && diceRoll1Winner === 'human') || (phase === 'SIDE_CARD_CHOICE_LOSER_1' && diceRoll1Winner === 'ai') || (phase === 'SIDE_CARD_CHOICE_WINNER_2' && diceRoll2Winner === 'human');
  const isDiceClickable = (phase === 'DICE_ROLL_1' || phase === 'DICE_ROLL_2') && currentPlayerForDiceRoll === 'human' && !isRolling && diceResult === null;
  const cardBaseWidth = 100; // from --card-width in CSS
  const cardGap = 10;
  const humanHandWidth = human.hand.length > 0 ? (human.hand.length * (cardBaseWidth + cardGap)) - cardGap : 0;
  const aiHandWidth = ai.hand.length > 0 ? (ai.hand.length * (cardBaseWidth + cardGap)) - cardGap : 0;

  const draggedIndex = useMemo(() => {
    if (!draggedCardId) return -1;
    return human.hand.findIndex(c => c.id === draggedCardId);
  }, [draggedCardId, human.hand]);

  return (
    <div className="app-wrapper">
      <div className="message-log-wrapper">
        <div className="message-log"><span>{displayedMessage}</span><span className="typing-cursor">_</span></div>
        {gameCount > 0 && (<div className="game-round-info">{`Game: ${gameCount} - Rnd: ${roundCount}`}</div>)}
      </div>

      <div className="game-container">
        {phase === 'GAME_OVER_SCREEN' && gameWinnerName && <GameOverScreen winnerName={gameWinnerName} onReset={() => { setPhase('SETUP'); }} />}
        <AILogPanel logs={aiLogs} isVisible={showAiLog} onClose={() => setShowAiLog(false)} />
        <div className="game-table-felt"></div>
        
        {phase === 'SETUP' && (
            <div className="setup-overlay">
              <div className="setup-content">
                  <div className="title-card">
                      <div className="title-card-art">♠</div>
                  </div>
                  <h1 className="main-title">Aced</h1>
                  <input type="text" placeholder="Enter your name" value={playerName} onChange={e => setPlayerName(e.target.value)} className="name-input"/>
                  <button className="start-game-button" onClick={handleStartGame} disabled={playerName.trim() === ''}>Start Game</button>
              </div>
            </div>
        )}

        {showCoinTossModal && (
            <div className="modal-overlay">
                <div className="modal-content">
                    <h2>Call the Coin Toss!</h2>
                    {playerCoinTossChoice ? (
                        <CoinFlipAnimation 
                            playerChoice={playerCoinTossChoice} 
                            onFlipEnd={(result) => {
                                const winner = playerCoinTossChoice === result ? 'human' : 'ai';
                                setCoinTossWinner(winner);
                                
                                const winnerName = winner === 'human' ? 'You' : ai.name;
                                queueMessage(`${winnerName} won the toss and will roll first after the deal.`);
                                
                                setTimeout(() => {
                                    setShowCoinTossModal(false);
                                    setPlayerCoinTossChoice(null);
                                    resetGame(true, winner);
                                }, 500);
                            }} 
                        />
                    ) : (
                        <div className="coin-toss-button">
                            <button onClick={() => setPlayerCoinTossChoice('heads')}>Heads</button>
                            <button onClick={() => setPlayerCoinTossChoice('tails')}>Tails</button>
                        </div>
                    )}
                </div>
            </div>
        )}
        
        {dragState.isActive && <DraggableCoins amount={dragState.amount} position={{ x: dragState.cursorX, y: dragState.cursorY }} />}
        
        {winnings.show && (
            <div className={`winnings-animation ${winnings.winner === 'human' ? 'for-human' : 'for-ai'}`}>
                <CoinPile count={winnings.amount} />
            </div>
        )}

        <div className={`player-area ai-area ${isCleaningUp ? 'cleanup-zone' : ''}`}>
          <div className="player-info">
              <CoinStack count={ai.coins} name={ai.name} />
          </div>
          <div className={`player-display ${phase === 'JOKER_STEAL' ? 'joker-target' : ''}`}>
              <div className="side-cards">
                  {ai.sideCards.map((card, i) => <CardComponent key={card.id} card={card} isFlipped={true} isTargetable={phase === 'JOKER_STEAL'} onClick={phase === 'JOKER_STEAL' ? () => handleStealCard('side', i) : undefined} zIndex={i} isSideCard={true} isCleanup={isCleaningUp} isRevealing={showdownState.finalCardId === card.id}/>)}
              </div>
              <div className="hand-wrapper">
                <div className="hand" style={{ width: `${aiHandWidth}px` }}>{ai.hand.map((card, i) => <CardComponent key={card?.id || `ai-hand-card-${i}`} card={card} isFlipped={showdownState.step === 'idle'} isTargetable={phase === 'JOKER_STEAL'} onClick={phase === 'JOKER_STEAL' ? () => handleStealCard('hand', i) : undefined} zIndex={i} style={{'--i': i} as React.CSSProperties} isHighlighted={showdownState.aiCards.includes(card.id)} isCleanup={isCleaningUp} />)}</div>
                <div className="used-jokers-area">{ai.usedJokers.map((card, i) => <CardComponent key={card.id} card={card} isFlipped={false} zIndex={i} isCleanup={isCleaningUp} />)}</div>
              </div>
          </div>
        </div>
        
        <div className={`center-area ${isCleaningUp ? 'cleanup-zone' : ''}`}>
            <div className="deck-area">
                <DeckPile count={deck.length} isShuffling={isShuffling} />
                <DiscardPile count={discardPile.length} />
            </div>
            <div className="center-cards-container">
              <div>{centerCards.slice(0, 3).map((c, i) => <CardComponent key={c.id} card={c} isFlipped={c.isFaceDown} zIndex={i} isHighlighted={showdownState.humanCards.includes(c.id) || showdownState.aiCards.includes(c.id)} isCleanup={isCleaningUp} />)}</div>
              <div>{centerCards.slice(3).map((c, i) => <CardComponent key={c.id} card={c} isFlipped={c.isFaceDown} zIndex={i} isHighlighted={showdownState.humanCards.includes(c.id) || showdownState.aiCards.includes(c.id)} isCleanup={isCleaningUp} />)}</div>
            </div>
        </div>

        <div className={`player-area human-area ${isCleaningUp ? 'cleanup-zone' : ''}`}>
             <div className="player-info">
              <CoinStack count={human.coins} name={human.name} onMouseDown={handleCoinDragStart} innerRef={humanCoinStackRef} />
            </div>
            <div className="player-display">
              <div className="hand-wrapper">
                  <div 
                    className="hand" 
                    style={{ width: `${humanHandWidth}px` }}
                    onDrop={handleDropOnHand}
                    onDragOver={(e) => e.preventDefault()}
                    onDragLeave={handleHandDragLeave}
                  >
                    {human.hand.map((card, i) => {
                      const isBeingDragged = card.id === draggedCardId;
                      let visualIndex = i;
                      
                      if (draggedIndex !== -1 && dropIndex !== null && !isBeingDragged) {
                          if (draggedIndex < dropIndex) { // Dragging right
                              if (i > draggedIndex && i < dropIndex) {
                                  visualIndex = i - 1;
                              }
                          } else { // Dragging left
                              if (i < draggedIndex && i >= dropIndex) {
                                  visualIndex = i + 1;
                              }
                          }
                      }

                      const isJustDropped = card.id === justDroppedCardId;

                      return (<CardComponent 
                        key={card?.id || `human-hand-card-${i}`} 
                        card={card} 
                        isFlipped={false} 
                        isPlayerCard={true} 
                        onUseJoker={ (phase === 'BETTING_1' || phase === 'BETTING_2') && playerToAct === 'human' ? () => handleUseJoker(card) : undefined } 
                        zIndex={i} 
                        style={{'--i': visualIndex} as React.CSSProperties}
                        isHighlighted={showdownState.humanCards.includes(card.id)} 
                        isCleanup={isCleaningUp} 
                        draggable={true}
                        onDragStart={(e) => handleCardDragStart(e, card.id)}
                        onDragOver={(e) => handleCardDragOver(e, i)}
                        onDragEnd={handleDragEnd}
                        className={`${isBeingDragged ? 'is-dragged' : ''} ${isJustDropped ? 'just-dropped' : ''}`}
                      />)
                    })}
                  </div>
                  <div className="used-jokers-area">{human.usedJokers.map((card, i) => <CardComponent key={card.id} card={card} isFlipped={false} zIndex={i} isCleanup={isCleaningUp} />)}</div>
              </div>
              <div className="side-cards">{human.sideCards.map((card, i) => <CardComponent key={card.id} card={card} isFlipped={true} isTargetable={isHumanSideCardTargetable} onClick={isHumanSideCardTargetable ? () => handleSideCardChoice(i) : undefined} zIndex={i} isSideCard={true} isCleanup={isCleaningUp} isRevealing={showdownState.finalCardId === card.id} /> )}</div>
            </div>
        </div>
        
        <div className="sidebar">
            <div className={`pot-area ${isOverPot ? 'drop-target-active' : ''}`} ref={potRef}>
                <div className="pot-display"><CoinPile count={pot} /></div>
            </div>
            <D4DiceComponent isRolling={isRolling} result={diceResult} onClick={handleDiceRoll} isClickable={isDiceClickable} />
            <div className="controls-panel">{renderPhaseSpecificControls()}</div>
            <div className="sidebar-buttons">
               <button className="log-toggle" onClick={() => setShowAiLog(true)}>📜 AI Log</button>
              <button className="fullscreen-toggle" onClick={toggleFullscreen}>
                  {isFullscreen ? '⤡' : '⛶'}
              </button>
            </div>
        </div>

      </div>
    </div>
  );
};

const container = document.getElementById('root');
const root = createRoot(container!);
root.render(<App />);