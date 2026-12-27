import {
  createInitialSnakeState,
  queueSnakeDirection,
  SNAKE_GRID_SIZE,
  SnakeGameState,
  stepSnakeState,
} from './call-snake-game';

describe('call-snake-game engine', () => {
  it('creates a 3-segment horizontal snake moving right with valid food', () => {
    const state = createInitialSnakeState(SNAKE_GRID_SIZE, () => 0);
    expect(state.snake.length).toBe(3);
    expect(state.direction).toBe('right');
    expect(state.score).toBe(0);
    expect(state.gameOver).toBe(false);
    expect(state.food).not.toBeNull();
    expect(state.snake.some((seg) => seg.x === state.food?.x && seg.y === state.food?.y)).toBe(
      false,
    );
  });

  it('ignores 180-degree reversals and caps direction queue at 2 turns', () => {
    let state = createInitialSnakeState(SNAKE_GRID_SIZE, () => 0);
    state = queueSnakeDirection(state, 'left');
    expect(state.queue).toEqual([]);

    state = queueSnakeDirection(state, 'up');
    state = queueSnakeDirection(state, 'down'); // opposite of queued 'up'
    expect(state.queue).toEqual(['up']);

    state = queueSnakeDirection(state, 'left');
    state = queueSnakeDirection(state, 'down'); // exceeds cap of 2
    expect(state.queue).toEqual(['up', 'left']);
  });

  it('moves forward normally without growing when not eating food', () => {
    const state: SnakeGameState = {
      snake: [
        { x: 5, y: 5 },
        { x: 4, y: 5 },
        { x: 3, y: 5 },
      ],
      direction: 'right',
      queue: [],
      food: { x: 10, y: 10 },
      score: 0,
      gameOver: false,
      won: false,
    };

    const next = stepSnakeState(state, 12, () => 0);
    expect(next.gameOver).toBe(false);
    expect(next.score).toBe(0);
    expect(next.snake).toEqual([
      { x: 6, y: 5 },
      { x: 5, y: 5 },
      { x: 4, y: 5 },
    ]);
  });

  it('grows the snake and increments score when eating food', () => {
    const state: SnakeGameState = {
      snake: [
        { x: 5, y: 5 },
        { x: 4, y: 5 },
        { x: 3, y: 5 },
      ],
      direction: 'right',
      queue: [],
      food: { x: 6, y: 5 },
      score: 2,
      gameOver: false,
      won: false,
    };

    const next = stepSnakeState(state, 12, () => 0);
    expect(next.gameOver).toBe(false);
    expect(next.score).toBe(3);
    expect(next.snake.length).toBe(4);
    expect(next.snake[0]).toEqual({ x: 6, y: 5 });
    expect(next.food).not.toEqual({ x: 6, y: 5 });
  });

  it('wraps around all four walls without ending the game', () => {
    const rightEdge: SnakeGameState = {
      snake: [
        { x: 15, y: 5 },
        { x: 14, y: 5 },
      ],
      direction: 'right',
      queue: [],
      food: { x: 1, y: 1 },
      score: 0,
      gameOver: false,
      won: false,
    };
    const wrappedRight = stepSnakeState(rightEdge, 16, () => 0);
    expect(wrappedRight.gameOver).toBe(false);
    expect(wrappedRight.snake[0]).toEqual({ x: 0, y: 5 });

    const leftEdge: SnakeGameState = {
      snake: [
        { x: 0, y: 5 },
        { x: 1, y: 5 },
      ],
      direction: 'left',
      queue: [],
      food: { x: 1, y: 1 },
      score: 0,
      gameOver: false,
      won: false,
    };
    const wrappedLeft = stepSnakeState(leftEdge, 16, () => 0);
    expect(wrappedLeft.gameOver).toBe(false);
    expect(wrappedLeft.snake[0]).toEqual({ x: 15, y: 5 });

    const bottomEdge: SnakeGameState = {
      snake: [
        { x: 5, y: 15 },
        { x: 5, y: 14 },
      ],
      direction: 'down',
      queue: [],
      food: { x: 1, y: 1 },
      score: 0,
      gameOver: false,
      won: false,
    };
    const wrappedBottom = stepSnakeState(bottomEdge, 16, () => 0);
    expect(wrappedBottom.gameOver).toBe(false);
    expect(wrappedBottom.snake[0]).toEqual({ x: 5, y: 0 });

    const topEdge: SnakeGameState = {
      snake: [
        { x: 5, y: 0 },
        { x: 5, y: 1 },
      ],
      direction: 'up',
      queue: [],
      food: { x: 1, y: 1 },
      score: 0,
      gameOver: false,
      won: false,
    };
    const wrappedTop = stepSnakeState(topEdge, 16, () => 0);
    expect(wrappedTop.gameOver).toBe(false);
    expect(wrappedTop.snake[0]).toEqual({ x: 5, y: 15 });
  });

  it('ends the game on self collision', () => {
    const state: SnakeGameState = {
      snake: [
        { x: 5, y: 5 },
        { x: 5, y: 6 },
        { x: 6, y: 6 },
        { x: 6, y: 5 },
        { x: 6, y: 4 },
        { x: 5, y: 4 },
        { x: 4, y: 4 },
      ],
      direction: 'right',
      queue: [],
      food: { x: 1, y: 1 },
      score: 4,
      gameOver: false,
      won: false,
    };

    const next = stepSnakeState(state, 16, () => 0);
    expect(next.gameOver).toBe(true);
  });
});
