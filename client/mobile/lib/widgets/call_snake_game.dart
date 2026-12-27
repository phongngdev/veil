import 'dart:async';
import 'dart:math';

import 'package:material_ui/material_ui.dart';

import '../core/veil_l10n.dart';

enum SnakeDirection { up, down, left, right }

class SnakePoint {
  const SnakePoint(this.x, this.y);

  final int x;
  final int y;

  @override
  bool operator ==(Object other) {
    return other is SnakePoint && other.x == x && other.y == y;
  }

  @override
  int get hashCode => Object.hash(x, y);
}

class SnakeGameEngine {
  SnakeGameEngine({
    this.gridSize = 16,
    Random? random,
    List<SnakePoint>? initialSnake,
    SnakeDirection initialDirection = SnakeDirection.right,
    SnakePoint? initialFood,
  }) : _random = random ?? Random() {
    if (initialSnake != null) {
      _snake = List<SnakePoint>.from(initialSnake);
      _direction = initialDirection;
      _food = initialFood ?? _spawnFood();
      _score = 0;
      _gameOver = false;
      _won = false;
    } else {
      reset();
    }
  }

  final int gridSize;
  final Random _random;

  late List<SnakePoint> _snake;
  late SnakeDirection _direction;
  final List<SnakeDirection> _queue = <SnakeDirection>[];
  SnakePoint? _food;
  int _score = 0;
  bool _gameOver = false;
  bool _won = false;

  List<SnakePoint> get snake => List<SnakePoint>.unmodifiable(_snake);
  SnakeDirection get direction => _direction;
  SnakePoint? get food => _food;
  int get score => _score;
  bool get gameOver => _gameOver;
  bool get won => _won;

  static bool isOpposite(SnakeDirection a, SnakeDirection b) {
    return (a == SnakeDirection.up && b == SnakeDirection.down) ||
        (a == SnakeDirection.down && b == SnakeDirection.up) ||
        (a == SnakeDirection.left && b == SnakeDirection.right) ||
        (a == SnakeDirection.right && b == SnakeDirection.left);
  }

  void reset() {
    final midY = gridSize ~/ 2;
    final headX = gridSize ~/ 2;
    _snake = <SnakePoint>[
      SnakePoint(headX, midY),
      SnakePoint(headX - 1, midY),
      SnakePoint(headX - 2, midY),
    ];
    _direction = SnakeDirection.right;
    _queue.clear();
    _score = 0;
    _gameOver = false;
    _won = false;
    _food = _spawnFood();
  }

  void queueDirection(SnakeDirection next) {
    if (_gameOver) return;
    final last = _queue.isNotEmpty ? _queue.last : _direction;
    if (last == next || isOpposite(last, next) || _queue.length >= 2) {
      return;
    }
    _queue.add(next);
  }

  void step() {
    if (_gameOver || _snake.isEmpty) return;
    if (_queue.isNotEmpty) {
      _direction = _queue.removeAt(0);
    }

    final head = _snake.first;
    final nextHead = switch (_direction) {
      SnakeDirection.up => SnakePoint(
        head.x,
        (head.y - 1 + gridSize) % gridSize,
      ),
      SnakeDirection.down => SnakePoint(head.x, (head.y + 1) % gridSize),
      SnakeDirection.left => SnakePoint(
        (head.x - 1 + gridSize) % gridSize,
        head.y,
      ),
      SnakeDirection.right => SnakePoint((head.x + 1) % gridSize, head.y),
    };

    final willEat = _food != null && nextHead == _food;
    final checkLength = willEat ? _snake.length : _snake.length - 1;
    for (var i = 0; i < checkLength; i++) {
      if (_snake[i] == nextHead) {
        _gameOver = true;
        return;
      }
    }

    _snake.insert(0, nextHead);
    if (willEat) {
      _score += 1;
      _food = _spawnFood();
      if (_food == null) {
        _won = true;
        _gameOver = true;
      }
    } else {
      _snake.removeLast();
    }
  }

  SnakePoint? _spawnFood() {
    final occupied = _snake.toSet();
    final freeCells = <SnakePoint>[];
    for (var y = 0; y < gridSize; y++) {
      for (var x = 0; x < gridSize; x++) {
        final point = SnakePoint(x, y);
        if (!occupied.contains(point)) {
          freeCells.add(point);
        }
      }
    }
    if (freeCells.isEmpty) return null;
    return freeCells[_random.nextInt(freeCells.length)];
  }
}

class SnakeIconPainter extends CustomPainter {
  const SnakeIconPainter({required this.color});

  final Color color;

  @override
  void paint(Canvas canvas, Size size) {
    final w = size.width;
    final h = size.height;
    final stroke = Paint()
      ..color = color
      ..style = PaintingStyle.stroke
      ..strokeWidth = w * 0.1
      ..strokeCap = StrokeCap.round
      ..strokeJoin = StrokeJoin.round;

    final path = Path()
      ..moveTo(w * 0.2, h * 0.72)
      ..cubicTo(w * 0.2, h * 0.58, w * 0.34, h * 0.56, w * 0.5, h * 0.56)
      ..cubicTo(w * 0.68, h * 0.56, w * 0.78, h * 0.48, w * 0.78, h * 0.38)
      ..cubicTo(w * 0.78, h * 0.28, w * 0.66, h * 0.24, w * 0.5, h * 0.24)
      ..lineTo(w * 0.32, h * 0.24)
      ..cubicTo(w * 0.22, h * 0.24, w * 0.22, h * 0.14, w * 0.34, h * 0.14)
      ..lineTo(w * 0.68, h * 0.14);

    canvas.drawPath(path, stroke);

    final headPaint = Paint()..color = color;
    canvas.drawCircle(Offset(w * 0.7, h * 0.14), w * 0.085, headPaint);

    final tongue = Paint()
      ..color = color
      ..strokeWidth = w * 0.06
      ..strokeCap = StrokeCap.round;
    canvas.drawLine(
      Offset(w * 0.78, h * 0.14),
      Offset(w * 0.9, h * 0.14),
      tongue,
    );
  }

  @override
  bool shouldRepaint(covariant SnakeIconPainter oldDelegate) {
    return oldDelegate.color != color;
  }
}

class CallSnakeGame extends StatefulWidget {
  const CallSnakeGame({
    super.key,
    required this.strings,
    required this.onClose,
  });

  final VeilStrings strings;
  final VoidCallback onClose;

  @override
  State<CallSnakeGame> createState() => _CallSnakeGameState();
}

class _CallSnakeGameState extends State<CallSnakeGame> {
  static const List<({String label, int ms})> _speeds = [
    (label: '1x', ms: 155),
    (label: '1.5x', ms: 110),
    (label: '2x', ms: 75),
  ];
  static const double _swipeThreshold = 18.0;

  late final SnakeGameEngine _engine;
  Timer? _timer;
  bool _paused = false;
  int _speedIndex = 0;
  int _bestScore = 0;
  Offset? _panAnchor;

  @override
  void initState() {
    super.initState();
    _engine = SnakeGameEngine();
    _startTimer();
  }

  void _startTimer() {
    _timer?.cancel();
    _timer = Timer.periodic(Duration(milliseconds: _speeds[_speedIndex].ms), (
      _,
    ) {
      if (!mounted || _paused || _engine.gameOver) return;
      setState(() {
        _engine.step();
        if (_engine.score > _bestScore) {
          _bestScore = _engine.score;
        }
      });
    });
  }

  void _cycleSpeed() {
    setState(() {
      _speedIndex = (_speedIndex + 1) % _speeds.length;
    });
    _startTimer();
  }

  @override
  void dispose() {
    _timer?.cancel();
    super.dispose();
  }

  void _togglePause() {
    if (_engine.gameOver) return;
    setState(() {
      _paused = !_paused;
    });
  }

  void _restart() {
    setState(() {
      _paused = false;
      _engine.reset();
    });
  }

  void _handlePanStart(DragStartDetails details) {
    _panAnchor = details.localPosition;
  }

  void _handlePanUpdate(DragUpdateDetails details) {
    final anchor = _panAnchor;
    if (anchor == null || _engine.gameOver) return;
    final delta = details.localPosition - anchor;
    if (delta.distance < _swipeThreshold) return;

    final SnakeDirection next;
    if (delta.dx.abs() >= delta.dy.abs()) {
      next = delta.dx > 0 ? SnakeDirection.right : SnakeDirection.left;
    } else {
      next = delta.dy > 0 ? SnakeDirection.down : SnakeDirection.up;
    }
    _engine.queueDirection(next);
    _panAnchor = details.localPosition;
  }

  void _handlePanEnd() {
    _panAnchor = null;
  }

  @override
  Widget build(BuildContext context) {
    final s = widget.strings;
    return Material(
      color: const Color(0xFF151922).withValues(alpha: 0.94),
      borderRadius: BorderRadius.circular(24),
      elevation: 16,
      child: Container(
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          borderRadius: BorderRadius.circular(24),
          border: Border.all(color: Colors.white.withValues(alpha: 0.14)),
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Row(
              children: [
                Container(
                  width: 28,
                  height: 28,
                  padding: const EdgeInsets.all(5),
                  decoration: BoxDecoration(
                    color: const Color(0xFF10B981).withValues(alpha: 0.18),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: const CustomPaint(
                    painter: SnakeIconPainter(color: Color(0xFF34D399)),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: Text(
                    s.snakeTitle,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
                      color: Colors.white,
                      fontWeight: FontWeight.w700,
                      fontSize: 14,
                    ),
                  ),
                ),
                _ScoreBadge(label: s.snakeScore, value: _engine.score),
                const SizedBox(width: 6),
                _ScoreBadge(label: s.snakeBest, value: _bestScore),
              ],
            ),
            const SizedBox(height: 10),
            ClipRRect(
              borderRadius: BorderRadius.circular(16),
              child: Container(
                decoration: BoxDecoration(
                  color: const Color(0xFF0D1117),
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(
                    color: Colors.white.withValues(alpha: 0.1),
                  ),
                ),
                child: AspectRatio(
                  aspectRatio: 1,
                  child: Stack(
                    fit: StackFit.expand,
                    children: [
                      GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        onPanStart: _handlePanStart,
                        onPanUpdate: _handlePanUpdate,
                        onPanEnd: (_) => _handlePanEnd(),
                        onPanCancel: _handlePanEnd,
                        child: CustomPaint(
                          painter: _SnakeBoardPainter(
                            gridSize: _engine.gridSize,
                            snake: _engine.snake,
                            direction: _engine.direction,
                            food: _engine.food,
                          ),
                        ),
                      ),
                      if (_engine.gameOver)
                        Container(
                          color: const Color(0xFF0D1117)
                              .withValues(alpha: 0.82),
                          padding: const EdgeInsets.all(16),
                          child: Column(
                            mainAxisAlignment: MainAxisAlignment.center,
                            children: [
                              Text(
                                s.snakeGameOver,
                                style: const TextStyle(
                                  color: Colors.white,
                                  fontSize: 18,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                              const SizedBox(height: 6),
                              Text(
                                '${s.snakeScore}: ${_engine.score} · ${s.snakeBest}: $_bestScore',
                                style: TextStyle(
                                  color: Colors.white.withValues(alpha: 0.75),
                                  fontSize: 12.5,
                                ),
                              ),
                              const SizedBox(height: 14),
                              Wrap(
                                spacing: 8,
                                runSpacing: 8,
                                alignment: WrapAlignment.center,
                                children: [
                                  FilledButton.icon(
                                    onPressed: _restart,
                                    icon: const Icon(
                                      Icons.replay_rounded,
                                      size: 16,
                                    ),
                                    label: Text(s.snakePlayAgain),
                                  ),
                                  OutlinedButton.icon(
                                    style: OutlinedButton.styleFrom(
                                      foregroundColor: Colors.white,
                                      side: BorderSide(
                                        color: Colors.white.withValues(
                                          alpha: 0.3,
                                        ),
                                      ),
                                    ),
                                    onPressed: widget.onClose,
                                    icon: const Icon(
                                      Icons.close_rounded,
                                      size: 16,
                                    ),
                                    label: Text(s.snakeClose),
                                  ),
                                ],
                              ),
                            ],
                          ),
                        ),
                    ],
                  ),
                ),
              ),
            ),
            const SizedBox(height: 8),
            Row(
              children: [
                Expanded(
                  child: Text(
                    s.snakeSwipeHint,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: Colors.white.withValues(alpha: 0.65),
                      fontSize: 11.5,
                    ),
                  ),
                ),
                Semantics(
                  label: s.snakeSpeed,
                  button: true,
                  child: Material(
                    color: Colors.white.withValues(alpha: 0.08),
                    borderRadius: BorderRadius.circular(14),
                    child: InkWell(
                      borderRadius: BorderRadius.circular(14),
                      onTap: _cycleSpeed,
                      child: Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 9,
                          vertical: 5,
                        ),
                        decoration: BoxDecoration(
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(
                            color: Colors.white.withValues(alpha: 0.16),
                          ),
                        ),
                        child: Text(
                          _speeds[_speedIndex].label,
                          style: const TextStyle(
                            color: Colors.white,
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
                Semantics(
                  label: _paused ? s.snakeResume : s.snakePause,
                  button: true,
                  child: IconButton(
                    visualDensity: VisualDensity.compact,
                    color: Colors.white,
                    onPressed: _engine.gameOver ? null : _togglePause,
                    icon: Icon(
                      _paused ? Icons.play_arrow_rounded : Icons.pause_rounded,
                      size: 20,
                    ),
                  ),
                ),
                Semantics(
                  label: s.snakeClose,
                  button: true,
                  child: IconButton(
                    visualDensity: VisualDensity.compact,
                    color: Colors.white,
                    onPressed: widget.onClose,
                    icon: const Icon(Icons.close_rounded, size: 20),
                  ),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}

class _ScoreBadge extends StatelessWidget {
  const _ScoreBadge({required this.label, required this.value});

  final String label;
  final int value;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: Colors.white.withValues(alpha: 0.08),
        borderRadius: BorderRadius.circular(12),
      ),
      child: Text(
        '$label: $value',
        style: const TextStyle(
          color: Colors.white,
          fontSize: 11,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

class _SnakeBoardPainter extends CustomPainter {
  const _SnakeBoardPainter({
    required this.gridSize,
    required this.snake,
    required this.direction,
    required this.food,
  });

  final int gridSize;
  final List<SnakePoint> snake;
  final SnakeDirection direction;
  final SnakePoint? food;

  @override
  void paint(Canvas canvas, Size size) {
    final cell = size.width / gridSize;

    // Background
    canvas.drawRect(
      Offset.zero & size,
      Paint()..color = const Color(0xFF0D1117),
    );

    // Subtle grid lines
    final gridPaint = Paint()
      ..color = Colors.white.withValues(alpha: 0.05)
      ..strokeWidth = 1;
    for (var i = 1; i < gridSize; i++) {
      final pos = i * cell;
      canvas.drawLine(Offset(pos, 0), Offset(pos, size.height), gridPaint);
      canvas.drawLine(Offset(0, pos), Offset(size.width, pos), gridPaint);
    }

    // Food with soft glow
    final foodPoint = food;
    if (foodPoint != null) {
      final center = Offset(
        (foodPoint.x + 0.5) * cell,
        (foodPoint.y + 0.5) * cell,
      );
      final radius = cell * 0.34;
      canvas.drawCircle(
        center,
        radius * 1.45,
        Paint()..color = const Color(0xFFF43F5E).withValues(alpha: 0.28),
      );
      canvas.drawCircle(
        center,
        radius,
        Paint()..color = const Color(0xFFF43F5E),
      );
      canvas.drawCircle(
        center - Offset(radius * 0.25, radius * 0.25),
        radius * 0.24,
        Paint()..color = const Color(0xFFFECDD3),
      );
    }

    // Snake segments
    final total = max(1, snake.length - 1);
    for (var i = snake.length - 1; i >= 0; i--) {
      final seg = snake[i];
      final isHead = i == 0;
      final pad = isHead ? cell * 0.08 : cell * 0.13;
      final rect = Rect.fromLTWH(
        seg.x * cell + pad,
        seg.y * cell + pad,
        cell - pad * 2,
        cell - pad * 2,
      );
      final r = Radius.circular(rect.width * (isHead ? 0.36 : 0.28));
      final t = i / total;
      final color = isHead
          ? const Color(0xFF34D399)
          : Color.lerp(const Color(0xFF10B981), const Color(0xFF047857), t)!;
      canvas.drawRRect(
        RRect.fromRectAndRadius(rect, r),
        Paint()..color = color,
      );

      if (isHead) {
        _drawEyes(canvas, rect, direction);
      }
    }
  }

  void _drawEyes(Canvas canvas, Rect rect, SnakeDirection dir) {
    final eyeRadius = max(1.3, rect.width * 0.11);
    const near = 0.28;
    const far = 0.72;
    final (Offset e1, Offset e2) = switch (dir) {
      SnakeDirection.up => (
        Offset(rect.left + rect.width * near, rect.top + rect.height * near),
        Offset(rect.left + rect.width * far, rect.top + rect.height * near),
      ),
      SnakeDirection.down => (
        Offset(rect.left + rect.width * near, rect.top + rect.height * far),
        Offset(rect.left + rect.width * far, rect.top + rect.height * far),
      ),
      SnakeDirection.left => (
        Offset(rect.left + rect.width * near, rect.top + rect.height * near),
        Offset(rect.left + rect.width * near, rect.top + rect.height * far),
      ),
      SnakeDirection.right => (
        Offset(rect.left + rect.width * far, rect.top + rect.height * near),
        Offset(rect.left + rect.width * far, rect.top + rect.height * far),
      ),
    };
    final paint = Paint()..color = const Color(0xFF06281E);
    canvas.drawCircle(e1, eyeRadius, paint);
    canvas.drawCircle(e2, eyeRadius, paint);
  }

  @override
  bool shouldRepaint(covariant _SnakeBoardPainter oldDelegate) {
    return true;
  }
}
