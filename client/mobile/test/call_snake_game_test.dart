import 'dart:math';

import 'package:flutter_test/flutter_test.dart';
import 'package:veil/widgets/call_snake_game.dart';

void main() {
  group('SnakeGameEngine', () {
    test('initializes a 3-segment snake moving right with valid food', () {
      final engine = SnakeGameEngine(random: Random(1));
      expect(engine.snake.length, 3);
      expect(engine.direction, SnakeDirection.right);
      expect(engine.score, 0);
      expect(engine.gameOver, isFalse);
      expect(engine.food, isNotNull);
      expect(engine.snake.contains(engine.food), isFalse);
    });

    test('prevents immediate 180-degree reversal and supports turning', () {
      final engine = SnakeGameEngine(
        initialSnake: const [
          SnakePoint(5, 5),
          SnakePoint(4, 5),
          SnakePoint(3, 5),
        ],
        initialFood: const SnakePoint(10, 10),
      );

      engine.queueDirection(SnakeDirection.left);
      engine.step();
      expect(engine.direction, SnakeDirection.right);
      expect(engine.snake.first, const SnakePoint(6, 5));

      engine.queueDirection(SnakeDirection.up);
      engine.step();
      expect(engine.direction, SnakeDirection.up);
      expect(engine.snake.first, const SnakePoint(6, 4));
    });

    test('grows snake and increments score when eating food', () {
      final engine = SnakeGameEngine(
        random: Random(2),
        initialSnake: const [
          SnakePoint(5, 5),
          SnakePoint(4, 5),
          SnakePoint(3, 5),
        ],
        initialFood: const SnakePoint(6, 5),
      );

      engine.step();
      expect(engine.gameOver, isFalse);
      expect(engine.score, 1);
      expect(engine.snake.length, 4);
      expect(engine.snake.first, const SnakePoint(6, 5));
      expect(engine.food, isNot(const SnakePoint(6, 5)));
    });

    test('wraps around all four walls without ending the game', () {
      final rightEngine = SnakeGameEngine(
        gridSize: 10,
        initialSnake: const [SnakePoint(9, 4), SnakePoint(8, 4)],
        initialDirection: SnakeDirection.right,
        initialFood: const SnakePoint(1, 1),
      );
      rightEngine.step();
      expect(rightEngine.gameOver, isFalse);
      expect(rightEngine.snake.first, const SnakePoint(0, 4));

      final leftEngine = SnakeGameEngine(
        gridSize: 10,
        initialSnake: const [SnakePoint(0, 4), SnakePoint(1, 4)],
        initialDirection: SnakeDirection.left,
        initialFood: const SnakePoint(1, 1),
      );
      leftEngine.step();
      expect(leftEngine.gameOver, isFalse);
      expect(leftEngine.snake.first, const SnakePoint(9, 4));

      final bottomEngine = SnakeGameEngine(
        gridSize: 10,
        initialSnake: const [SnakePoint(4, 9), SnakePoint(4, 8)],
        initialDirection: SnakeDirection.down,
        initialFood: const SnakePoint(1, 1),
      );
      bottomEngine.step();
      expect(bottomEngine.gameOver, isFalse);
      expect(bottomEngine.snake.first, const SnakePoint(4, 0));

      final topEngine = SnakeGameEngine(
        gridSize: 10,
        initialSnake: const [SnakePoint(4, 0), SnakePoint(4, 1)],
        initialDirection: SnakeDirection.up,
        initialFood: const SnakePoint(1, 1),
      );
      topEngine.step();
      expect(topEngine.gameOver, isFalse);
      expect(topEngine.snake.first, const SnakePoint(4, 9));
    });

    test('ends game on self collision', () {
      final engine = SnakeGameEngine(
        gridSize: 10,
        initialSnake: const [
          SnakePoint(5, 5),
          SnakePoint(5, 6),
          SnakePoint(6, 6),
          SnakePoint(6, 5),
          SnakePoint(6, 4),
          SnakePoint(5, 4),
          SnakePoint(4, 4),
        ],
        initialFood: const SnakePoint(1, 1),
      );

      engine.step();
      expect(engine.gameOver, isTrue);
    });
  });
}
