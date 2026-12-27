import 'package:flutter_webrtc/flutter_webrtc.dart';
import 'package:material_ui/material_ui.dart';

import '../core/veil_l10n.dart';
import '../state/call_controller.dart';
import '../state/veil_controller.dart';
import '../widgets/call_snake_game.dart';
import '../widgets/face_avatar_view.dart';
import '../widgets/veil_avatar.dart';

class CallOverlay extends StatefulWidget {
  const CallOverlay({super.key, required this.controller});

  final VeilController controller;

  @override
  State<CallOverlay> createState() => _CallOverlayState();
}

class _CallOverlayState extends State<CallOverlay> {
  bool _snakeOpen = false;
  bool _avatarMenuOpen = false;

  @override
  void initState() {
    super.initState();
    widget.controller.call.addListener(_handleCallChanged);
  }

  @override
  void didUpdateWidget(covariant CallOverlay oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.controller.call != widget.controller.call) {
      oldWidget.controller.call.removeListener(_handleCallChanged);
      widget.controller.call.addListener(_handleCallChanged);
    }
  }

  @override
  void dispose() {
    widget.controller.call.removeListener(_handleCallChanged);
    super.dispose();
  }

  void _handleCallChanged() {
    final call = widget.controller.call;
    final shouldClose =
        call.phase == CallPhase.idle ||
        call.phase == CallPhase.ended ||
        call.phase == CallPhase.incoming ||
        call.minimized;
    if (shouldClose && (_snakeOpen || _avatarMenuOpen) && mounted) {
      setState(() {
        _snakeOpen = false;
        _avatarMenuOpen = false;
      });
    }
  }

  String _formatDuration(int totalSeconds) {
    final mins = (totalSeconds ~/ 60).toString().padLeft(2, '0');
    final secs = (totalSeconds % 60).toString().padLeft(2, '0');
    return '$mins:$secs';
  }

  String _statusText(CallController call, VeilStrings s) {
    return switch (call.phase) {
      CallPhase.outgoing => s.calling,
      CallPhase.incoming =>
        call.activeCall?.mediaType == 'video'
            ? s.incomingVideoCall
            : s.incomingVoiceCall,
      CallPhase.connecting => s.connecting,
      CallPhase.reconnecting => s.reconnectingCall,
      CallPhase.active => _formatDuration(call.elapsedSeconds),
      CallPhase.ended => s.callEnded,
      CallPhase.idle => '',
    };
  }

  @override
  Widget build(BuildContext context) {
    final controller = widget.controller;
    return AnimatedBuilder(
      animation: controller.call,
      builder: (context, _) {
        final call = controller.call;
        final info = call.activeCall;
        if (call.phase == CallPhase.idle || info == null) {
          return const SizedBox.shrink();
        }
        final s = VeilStrings(controller.localeCode);

        if (call.minimized) {
          return _buildMinimizedBanner(call, info, s);
        }

        return Material(
          color: const Color(0xFF0B0D12),
          child: call.phase == CallPhase.incoming
              ? _buildIncoming(context, call, info, s)
              : _buildActiveCall(context, call, info, s),
        );
      },
    );
  }

  Widget _buildMinimizedBanner(
    CallController call,
    ActiveCallInfo info,
    VeilStrings s,
  ) {
    return SafeArea(
      bottom: false,
      child: Align(
        alignment: Alignment.topCenter,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
          child: Material(
            color: const Color(0xFF16A34A),
            borderRadius: BorderRadius.circular(24),
            elevation: 6,
            child: InkWell(
              borderRadius: BorderRadius.circular(24),
              onTap: () => call.setMinimized(false),
              child: Padding(
                padding: const EdgeInsets.symmetric(
                  horizontal: 16,
                  vertical: 10,
                ),
                child: Row(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    Icon(
                      info.mediaType == 'video'
                          ? Icons.videocam_rounded
                          : Icons.call_rounded,
                      color: Colors.white,
                      size: 18,
                    ),
                    const SizedBox(width: 8),
                    Flexible(
                      child: Text(
                        '${info.peer.displayName} · ${_statusText(call, s)}',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          color: Colors.white,
                          fontWeight: FontWeight.w700,
                          fontSize: 13.5,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    const Icon(
                      Icons.open_in_full_rounded,
                      color: Colors.white70,
                      size: 16,
                    ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildIncoming(
    BuildContext context,
    CallController call,
    ActiveCallInfo info,
    VeilStrings s,
  ) {
    final isVideo = info.mediaType == 'video';
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 28, vertical: 32),
        child: Column(
          children: [
            const Spacer(),
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(
                  color: Colors.white.withValues(alpha: 0.14),
                  width: 2,
                ),
              ),
              child: VeilAvatar(
                controller: widget.controller,
                userId: info.peer.id,
                displayName: info.peer.displayName,
                hasAvatar: info.peer.hasAvatar,
                radius: 56,
              ),
            ),
            const SizedBox(height: 24),
            Text(
              info.peer.displayName,
              textAlign: TextAlign.center,
              style: const TextStyle(
                color: Colors.white,
                fontSize: 28,
                fontWeight: FontWeight.w800,
                letterSpacing: -0.5,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              _statusText(call, s),
              style: TextStyle(
                color: Colors.white.withValues(alpha: 0.72),
                fontSize: 16,
              ),
            ),
            const Spacer(flex: 2),
            Row(
              mainAxisAlignment: MainAxisAlignment.spaceEvenly,
              children: [
                _RoundCallButton(
                  icon: Icons.call_end_rounded,
                  label: s.decline,
                  background: const Color(0xFFDC2626),
                  onPressed: call.rejectCall,
                  size: 68,
                ),
                if (isVideo)
                  _RoundCallButton(
                    icon: Icons.call_rounded,
                    label: s.voiceCall,
                    background: Colors.white.withValues(alpha: 0.16),
                    onPressed: () => call.acceptCall(withVideo: false),
                    size: 56,
                  ),
                _RoundCallButton(
                  icon: isVideo ? Icons.videocam_rounded : Icons.call_rounded,
                  label: s.accept,
                  background: const Color(0xFF16A34A),
                  onPressed: () => call.acceptCall(withVideo: isVideo),
                  size: 68,
                ),
              ],
            ),
            const SizedBox(height: 16),
          ],
        ),
      ),
    );
  }

  Widget _buildActiveCall(
    BuildContext context,
    CallController call,
    ActiveCallInfo info,
    VeilStrings s,
  ) {
    final isVideoCall = info.mediaType == 'video' || call.videoEnabled;
    final showRemoteVideo =
        call.renderersReady &&
        call.remoteRenderer != null &&
        (call.peerVideoEnabled || call.hasRemoteVideo) &&
        call.phase != CallPhase.ended;
    final showLocalPip =
        call.videoEnabled &&
        call.renderersReady &&
        call.localRenderer != null &&
        call.phase != CallPhase.ended;

    return Stack(
      fit: StackFit.expand,
      children: [
        if (showRemoteVideo)
          RTCVideoView(
            call.remoteRenderer!,
            objectFit: RTCVideoViewObjectFit.RTCVideoViewObjectFitCover,
          )
        else if (call.peerAvatarPreset != FaceAvatarPreset.off &&
            call.phase != CallPhase.ended)
          FaceAvatarView(
            preset: call.peerAvatarPreset,
            expressionListenable: call.peerAvatarExpression,
          )
        else
          Center(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    shape: BoxShape.circle,
                    border: Border.all(
                      color: call.phase == CallPhase.active
                          ? const Color(0xFF22C55E).withValues(alpha: 0.45)
                          : Colors.white.withValues(alpha: 0.14),
                      width: 2.5,
                    ),
                  ),
                  child: VeilAvatar(
                    controller: widget.controller,
                    userId: info.peer.id,
                    displayName: info.peer.displayName,
                    hasAvatar: info.peer.hasAvatar,
                    radius: 56,
                  ),
                ),
                const SizedBox(height: 22),
                Text(
                  info.peer.displayName,
                  style: const TextStyle(
                    color: Colors.white,
                    fontSize: 26,
                    fontWeight: FontWeight.w800,
                    letterSpacing: -0.4,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  _statusText(call, s),
                  style: TextStyle(
                    color: Colors.white.withValues(alpha: 0.72),
                    fontSize: 16,
                  ),
                ),
                if (call.peerAudioMuted && call.phase == CallPhase.active) ...[
                  const SizedBox(height: 12),
                  Container(
                    padding: const EdgeInsets.symmetric(
                      horizontal: 12,
                      vertical: 5,
                    ),
                    decoration: BoxDecoration(
                      color: Colors.white.withValues(alpha: 0.12),
                      borderRadius: BorderRadius.circular(16),
                    ),
                    child: Row(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        const Icon(
                          Icons.mic_off_rounded,
                          color: Colors.white70,
                          size: 15,
                        ),
                        const SizedBox(width: 6),
                        Text(
                          s.peerMuted,
                          style: const TextStyle(
                            color: Colors.white70,
                            fontSize: 12.5,
                          ),
                        ),
                      ],
                    ),
                  ),
                ],
              ],
            ),
          ),
        // Top overlay bar
        SafeArea(
          bottom: false,
          child: Align(
            alignment: Alignment.topCenter,
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              child: Row(
                children: [
                  if (call.phase != CallPhase.ended)
                    IconButton(
                      style: IconButton.styleFrom(
                        backgroundColor: Colors.black38,
                        foregroundColor: Colors.white,
                      ),
                      icon: const Icon(Icons.keyboard_arrow_down_rounded),
                      onPressed: () => call.setMinimized(true),
                    )
                  else
                    const SizedBox(width: 48),
                  if (showRemoteVideo)
                    Expanded(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            info.peer.displayName,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              color: Colors.white,
                              fontWeight: FontWeight.w700,
                              fontSize: 16,
                              shadows: [
                                Shadow(color: Colors.black87, blurRadius: 8),
                              ],
                            ),
                          ),
                          Text(
                            _statusText(call, s),
                            style: const TextStyle(
                              color: Colors.white70,
                              fontSize: 12.5,
                              shadows: [
                                Shadow(color: Colors.black87, blurRadius: 8),
                              ],
                            ),
                          ),
                        ],
                      ),
                    )
                  else
                    const Spacer(),
                  const SizedBox(width: 48),
                ],
              ),
            ),
          ),
        ),
        // Local PiP video or Face Avatar
        if (call.localAvatarPreset != FaceAvatarPreset.off &&
            call.phase != CallPhase.ended)
          SafeArea(
            child: Align(
              alignment: Alignment.topRight,
              child: Padding(
                padding: const EdgeInsets.only(top: 56, right: 16),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(16),
                  child: Container(
                    width: 104,
                    height: 148,
                    decoration: BoxDecoration(
                      color: Colors.black54,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(
                        color: Colors.white.withValues(alpha: 0.25),
                      ),
                    ),
                    child: FaceAvatarView(
                      preset: call.localAvatarPreset,
                      expressionListenable: call.localAvatarExpression,
                      compact: true,
                    ),
                  ),
                ),
              ),
            ),
          )
        else if (showLocalPip)
          SafeArea(
            child: Align(
              alignment: Alignment.topRight,
              child: Padding(
                padding: const EdgeInsets.only(top: 56, right: 16),
                child: ClipRRect(
                  borderRadius: BorderRadius.circular(16),
                  child: Container(
                    width: 104,
                    height: 148,
                    decoration: BoxDecoration(
                      color: Colors.black54,
                      borderRadius: BorderRadius.circular(16),
                      border: Border.all(
                        color: Colors.white.withValues(alpha: 0.25),
                      ),
                    ),
                    child: RTCVideoView(
                      call.localRenderer!,
                      mirror: true,
                      objectFit:
                          RTCVideoViewObjectFit.RTCVideoViewObjectFitCover,
                    ),
                  ),
                ),
              ),
            ),
          ),
        // Subtle Snake trigger (opposite local PiP) or open game panel
        if (call.phase != CallPhase.ended && !_snakeOpen)
          SafeArea(
            child: Align(
              alignment: Alignment.topLeft,
              child: Padding(
                padding: const EdgeInsets.only(top: 64, left: 16),
                child: Semantics(
                  label: s.snakeOpen,
                  button: true,
                  child: Opacity(
                    opacity: 0.28,
                    child: Material(
                      color: Colors.black.withValues(alpha: 0.45),
                      shape: CircleBorder(
                        side: BorderSide(
                          color: Colors.white.withValues(alpha: 0.22),
                        ),
                      ),
                      child: InkWell(
                        customBorder: const CircleBorder(),
                        onTap: () => setState(() => _snakeOpen = true),
                        child: const SizedBox(
                          width: 40,
                          height: 40,
                          child: Padding(
                            padding: EdgeInsets.all(9),
                            child: CustomPaint(
                              painter: SnakeIconPainter(color: Colors.white),
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                ),
              ),
            ),
          )
        else if (call.phase != CallPhase.ended && _snakeOpen)
          SafeArea(
            child: Padding(
              padding: const EdgeInsets.fromLTRB(20, 60, 20, 116),
              child: Center(
                child: ConstrainedBox(
                  constraints: const BoxConstraints(maxWidth: 340),
                  child: CallSnakeGame(
                    strings: s,
                    onClose: () => setState(() => _snakeOpen = false),
                  ),
                ),
              ),
            ),
          ),
        // Error pill + bottom control dock
        SafeArea(
          top: false,
          child: Align(
            alignment: Alignment.bottomCenter,
            child: Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (call.errorMessage != null)
                    Container(
                      margin: const EdgeInsets.only(bottom: 12),
                      padding: const EdgeInsets.symmetric(
                        horizontal: 14,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: const Color(0xFF7F1D1D).withValues(alpha: 0.9),
                        borderRadius: BorderRadius.circular(14),
                      ),
                      child: Text(
                        call.errorMessage!,
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          color: Colors.white,
                          fontSize: 12.5,
                        ),
                      ),
                    ),
                  if (_avatarMenuOpen && call.phase != CallPhase.ended)
                    Container(
                      margin: const EdgeInsets.only(bottom: 12),
                      padding: const EdgeInsets.all(14),
                      decoration: BoxDecoration(
                        color: const Color(0xFF171A21).withValues(alpha: 0.94),
                        borderRadius: BorderRadius.circular(24),
                        border: Border.all(
                          color: Colors.white.withValues(alpha: 0.12),
                        ),
                      ),
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: [
                                    Text(
                                      s.avatarTitle,
                                      style: const TextStyle(
                                        color: Colors.white,
                                        fontSize: 13,
                                        fontWeight: FontWeight.w700,
                                      ),
                                    ),
                                    Text(
                                      s.avatarHint,
                                      style: TextStyle(
                                        color: Colors.white.withValues(
                                          alpha: 0.65,
                                        ),
                                        fontSize: 11,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              IconButton(
                                visualDensity: VisualDensity.compact,
                                color: Colors.white70,
                                onPressed: () =>
                                    setState(() => _avatarMenuOpen = false),
                                icon: const Icon(Icons.close_rounded, size: 18),
                              ),
                            ],
                          ),
                          const SizedBox(height: 10),
                          GridView.count(
                            shrinkWrap: true,
                            physics: const NeverScrollableScrollPhysics(),
                            crossAxisCount: 4,
                            mainAxisSpacing: 8,
                            crossAxisSpacing: 8,
                            childAspectRatio: 1.05,
                            children: [
                              for (final (preset, icon, label) in [
                                (FaceAvatarPreset.off, '🚫', s.avatarOff),
                                (FaceAvatarPreset.veil, '🎭', s.avatarVeil),
                                (FaceAvatarPreset.fox, '🦊', s.avatarFox),
                                (FaceAvatarPreset.cat, '🐱', s.avatarCat),
                                (FaceAvatarPreset.robot, '🤖', s.avatarRobot),
                                (FaceAvatarPreset.dog, '🐶', s.avatarDog),
                                (
                                  FaceAvatarPreset.chicken,
                                  '🐔',
                                  s.avatarChicken,
                                ),
                                (FaceAvatarPreset.cow, '🐮', s.avatarCow),
                              ])
                                Material(
                                  color: call.localAvatarPreset == preset
                                      ? const Color(0xFF10B981)
                                            .withValues(alpha: 0.25)
                                      : Colors.white.withValues(alpha: 0.07),
                                  borderRadius: BorderRadius.circular(14),
                                  child: InkWell(
                                    borderRadius: BorderRadius.circular(14),
                                    onTap: call.avatarLoading
                                        ? null
                                        : () => call.setFaceAvatar(preset),
                                    child: Container(
                                      decoration: BoxDecoration(
                                        borderRadius: BorderRadius.circular(14),
                                        border: Border.all(
                                          color:
                                              call.localAvatarPreset == preset
                                              ? const Color(0xFF34D399)
                                              : Colors.white.withValues(
                                                  alpha: 0.1,
                                                ),
                                        ),
                                      ),
                                      child: Column(
                                        mainAxisAlignment:
                                            MainAxisAlignment.center,
                                        children: [
                                          Text(
                                            icon,
                                            style: const TextStyle(
                                              fontSize: 18,
                                            ),
                                          ),
                                          const SizedBox(height: 2),
                                          Text(
                                            label,
                                            maxLines: 1,
                                            overflow: TextOverflow.ellipsis,
                                            style: const TextStyle(
                                              color: Colors.white,
                                              fontSize: 10.5,
                                              fontWeight: FontWeight.w600,
                                            ),
                                          ),
                                        ],
                                      ),
                                    ),
                                  ),
                                ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  if (call.phase != CallPhase.ended)
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 10,
                        vertical: 12,
                      ),
                      decoration: BoxDecoration(
                        color: const Color(0xFF171A21).withValues(alpha: 0.88),
                        borderRadius: BorderRadius.circular(36),
                        border: Border.all(
                          color: Colors.white.withValues(alpha: 0.1),
                        ),
                      ),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.spaceEvenly,
                        children: [
                          _RoundCallButton(
                            icon: call.audioMuted
                                ? Icons.mic_off_rounded
                                : Icons.mic_rounded,
                            label: call.audioMuted ? s.unmuteMic : s.muteMic,
                            background: call.audioMuted
                                ? Colors.white
                                : Colors.white.withValues(alpha: 0.15),
                            foreground: call.audioMuted
                                ? Colors.black
                                : Colors.white,
                            onPressed: call.toggleAudioMuted,
                          ),
                          _RoundCallButton(
                            icon: call.speakerOn
                                ? Icons.volume_up_rounded
                                : Icons.volume_down_rounded,
                            label: s.speaker,
                            background: call.speakerOn
                                ? Colors.white
                                : Colors.white.withValues(alpha: 0.15),
                            foreground: call.speakerOn
                                ? Colors.black
                                : Colors.white,
                            onPressed: call.toggleSpeaker,
                          ),
                          if (isVideoCall)
                            _RoundCallButton(
                              icon: call.videoEnabled
                                  ? Icons.videocam_rounded
                                  : Icons.videocam_off_rounded,
                              label: s.camera,
                              background: call.videoEnabled
                                  ? Colors.white.withValues(alpha: 0.15)
                                  : Colors.white,
                              foreground: call.videoEnabled
                                  ? Colors.white
                                  : Colors.black,
                              onPressed: call.toggleVideoEnabled,
                            ),
                          _RoundCallButton(
                            icon: Icons.face_retouching_natural_rounded,
                            label: s.avatar,
                            background:
                                call.localAvatarPreset != FaceAvatarPreset.off
                                ? Colors.white
                                : Colors.white.withValues(alpha: 0.15),
                            foreground:
                                call.localAvatarPreset != FaceAvatarPreset.off
                                ? Colors.black
                                : Colors.white,
                            onPressed: () => setState(
                              () => _avatarMenuOpen = !_avatarMenuOpen,
                            ),
                          ),
                          if (call.videoEnabled)
                            _RoundCallButton(
                              icon: Icons.cameraswitch_rounded,
                              label: s.flipCamera,
                              background: Colors.white.withValues(alpha: 0.15),
                              onPressed: call.switchCamera,
                            ),
                          _RoundCallButton(
                            icon: Icons.call_end_rounded,
                            label: s.endCall,
                            background: const Color(0xFFDC2626),
                            onPressed: call.phase == CallPhase.outgoing
                                ? call.cancelCall
                                : call.hangup,
                          ),
                        ],
                      ),
                    ),
                ],
              ),
            ),
          ),
        ),
      ],
    );
  }
}

class _RoundCallButton extends StatelessWidget {
  const _RoundCallButton({
    required this.icon,
    required this.label,
    required this.background,
    this.foreground = Colors.white,
    required this.onPressed,
    this.size = 46,
  });

  final IconData icon;
  final String label;
  final Color background;
  final Color foreground;
  final VoidCallback onPressed;
  final double size;

  @override
  Widget build(BuildContext context) {
    return Column(
      mainAxisSize: MainAxisSize.min,
      children: [
        Material(
          color: background,
          shape: const CircleBorder(),
          child: InkWell(
            customBorder: const CircleBorder(),
            onTap: onPressed,
            child: SizedBox(
              width: size,
              height: size,
              child: Icon(icon, color: foreground, size: size * 0.46),
            ),
          ),
        ),
        const SizedBox(height: 6),
        Text(
          label,
          style: TextStyle(
            color: Colors.white.withValues(alpha: 0.78),
            fontSize: 11,
            fontWeight: FontWeight.w500,
          ),
        ),
      ],
    );
  }
}
