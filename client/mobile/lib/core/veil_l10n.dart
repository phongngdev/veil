class VeilStrings {
  const VeilStrings(this.code);

  final String code;

  bool get isVi => code == 'vi';

  // Common
  String get cancel => isVi ? 'Hủy' : 'Cancel';
  String get save => isVi ? 'Lưu' : 'Save';
  String get create => isVi ? 'Tạo' : 'Create';
  String get join => isVi ? 'Tham gia' : 'Join';
  String get search => isVi ? 'Tìm' : 'Search';
  String get copy => isVi ? 'Sao chép' : 'Copy';
  String get copied => isVi ? 'Đã sao chép mã mời' : 'Invite code copied';
  String get close => isVi ? 'Đóng' : 'Close';
  String get online => isVi ? 'Trực tuyến' : 'Online';
  String get away => isVi ? 'Vắng mặt' : 'Away';
  String get offline => isVi ? 'Ngoại tuyến' : 'Offline';
  String get typing => isVi ? 'Đang nhập…' : 'Typing…';
  String get reconnecting => isVi ? 'Đang kết nối lại…' : 'Reconnecting…';

  // Auth
  String get signInTitle => isVi ? 'Đăng nhập vào Veil' : 'Sign in to Veil';
  String get createAccountTitle =>
      isVi ? 'Tạo tài khoản mới' : 'Create your account';
  String get authSubtitle => isVi
      ? 'Nhắn tin riêng tư, đồng bộ thời gian thực trên mọi thiết bị.'
      : 'Private real-time messaging across your devices.';
  String get displayName => isVi ? 'Tên hiển thị' : 'Display name';
  String get username => isVi ? 'Tên người dùng' : 'Username';
  String get usernameHelper => isVi
      ? '3–32 chữ cái, số hoặc dấu gạch dưới.'
      : '3–32 letters, numbers, or underscores.';
  String get password => isVi ? 'Mật khẩu' : 'Password';
  String get passwordHelper =>
      isVi ? 'Dùng 15–128 ký tự.' : 'Use 15–128 characters.';
  String get serverUrl => isVi ? 'Địa chỉ máy chủ' : 'Server URL';
  String get hideServerUrl => isVi ? 'Ẩn địa chỉ máy chủ' : 'Hide server URL';
  String get backendServerUrl =>
      isVi ? 'URL máy chủ backend' : 'Backend Server URL';
  String get serverUrlHint => isVi
      ? 'Dùng IP Tailscale hoặc tên miền MagicDNS.'
      : 'Use your Tailscale IP or MagicDNS URL.';
  String get signInButton => isVi ? 'Đăng nhập' : 'Sign in';
  String get createAccountButton => isVi ? 'Tạo tài khoản' : 'Create account';
  String get backToSignIn => isVi ? 'Quay lại đăng nhập' : 'Back to sign in';
  String get switchToRegister =>
      isVi ? 'Tạo tài khoản mới' : 'Create an account';
  String get accountCreated => isVi
      ? 'Đã tạo tài khoản. Đăng nhập để tiếp tục.'
      : 'Account created. Sign in to continue.';

  // Navigation
  String get tabChats => isVi ? 'Trò chuyện' : 'Chats';
  String get tabFriends => isVi ? 'Bạn bè' : 'Friends';
  String get tabSettings => isVi ? 'Cài đặt' : 'Settings';

  // Chats
  String get filterConversations =>
      isVi ? 'Tìm cuộc trò chuyện…' : 'Filter conversations…';
  String get noConversations =>
      isVi ? 'Chưa có cuộc trò chuyện nào' : 'No conversations yet';
  String get noConversationsHint => isVi
      ? 'Thêm bạn ở mục Bạn bè hoặc tạo nhóm mới để bắt đầu.'
      : 'Add friends or create a group to start messaging.';
  String get noMessagesYet => isVi ? 'Chưa có tin nhắn' : 'No messages yet';
  String get messageDeleted => isVi ? 'Tin nhắn đã bị xóa' : 'Message deleted';
  String get voiceCall => isVi ? 'Cuộc gọi thoại' : 'Voice call';
  String get videoCall => isVi ? 'Cuộc gọi video' : 'Video call';
  String get sentAttachment => isVi ? 'Đã gửi một tệp' : 'Sent an attachment';
  String get sentAttachments =>
      isVi ? 'Đã gửi tệp đính kèm' : 'Sent attachments';
  String get stickers => isVi ? 'Nhãn dán' : 'Stickers';
  String get sentSticker => isVi ? 'Đã gửi một nhãn dán' : 'Sent a sticker';
  String get youPrefix => isVi ? 'Bạn' : 'You';
  String get createGroup => isVi ? 'Tạo nhóm' : 'Create group';
  String get groupName => isVi ? 'Tên nhóm' : 'Group name';
  String get joinGroup => isVi ? 'Tham gia nhóm' : 'Join group';
  String get inviteCodeOrLink =>
      isVi ? 'Mã hoặc liên kết mời' : 'Invite code or link';
  String get scanQrCode => isVi ? 'Quét mã QR' : 'Scan QR code';
  String get scanQrHint => isVi
      ? 'Đưa mã QR mời vào nhóm vào khung hình'
      : 'Point the camera at a group invite QR code';
  String get groupQrCode => isVi ? 'Mã QR nhóm' : 'Group QR code';
  String get cameraPermissionError => isVi
      ? 'Không thể mở camera. Hãy kiểm tra quyền camera.'
      : 'Unable to access camera. Please check camera permission.';
  String get yesterday => isVi ? 'Hôm qua' : 'Yesterday';
  String get today => isVi ? 'Hôm nay' : 'Today';

  // Thread
  String get loadOlderMessages =>
      isVi ? 'Tải tin nhắn cũ hơn' : 'Load older messages';
  String get writeMessage => isVi ? 'Nhập tin nhắn…' : 'Write a message…';
  String get readOnlyConversation => isVi
      ? 'Cuộc trò chuyện này chỉ có thể xem.'
      : 'This conversation is read-only.';
  String get reply => isVi ? 'Trả lời' : 'Reply';
  String get edit => isVi ? 'Chỉnh sửa' : 'Edit';
  String get delete => isVi ? 'Xóa' : 'Delete';
  String get editMessage => isVi ? 'Chỉnh sửa tin nhắn' : 'Edit message';
  String get replyingTo => isVi ? 'Đang trả lời' : 'Replying to';
  String get uploading => isVi ? 'Đang tải lên…' : 'Uploading…';
  String get sending => isVi ? 'Đang gửi…' : 'Sending…';
  String get failed => isVi ? 'Thất bại' : 'Failed';
  String get read => isVi ? 'Đã xem' : 'Read';
  String get delivered => isVi ? 'Đã nhận' : 'Delivered';
  String get sent => isVi ? 'Đã gửi' : 'Sent';
  String get edited => isVi ? 'đã sửa' : 'edited';
  String get membersLabel => isVi ? 'thành viên' : 'members';
  String get mute => isVi ? 'Tắt thông báo' : 'Mute';
  String get unmute => isVi ? 'Bật thông báo' : 'Unmute';
  String get groupDetails => isVi ? 'Chi tiết nhóm' : 'Group details';
  String get inviteLinks => isVi ? 'Liên kết mời' : 'Invite links';
  String get newInvite => isVi ? 'Tạo mã mời' : 'New invite';
  String get noInvites =>
      isVi ? 'Chưa có mã mời nào đang hoạt động.' : 'No active invite links.';
  String get leaveGroup => isVi ? 'Rời nhóm' : 'Leave group';
  String get dissolveGroup => isVi ? 'Giải tán nhóm' : 'Dissolve group';
  String get dissolveConfirm => isVi
      ? 'Mọi thành viên sẽ không thể gửi tin nhắn mới nữa.'
      : 'Members will no longer be able to send messages in this group.';
  String get leaveConfirm => isVi
      ? 'Bạn sẽ rời khỏi cuộc trò chuyện nhóm này.'
      : 'You will leave this group conversation.';
  String get encryptedMessage =>
      isVi ? 'Tin nhắn được mã hoá' : 'Encrypted message';
  String get decryptionFailed => isVi
      ? 'Không thể giải mã trên thiết bị này'
      : 'Unable to decrypt on this device';
  String get e2eeTitle =>
      isVi ? 'Mã hoá đầu cuối (E2EE)' : 'End-to-end encryption';
  String get e2eeEnabled => isVi
      ? 'Cuộc trò chuyện này đang bật mã hoá đầu cuối.'
      : 'End-to-end encryption is on for this chat.';
  String get e2eeDisabled => isVi
      ? 'Cuộc trò chuyện này chưa bật mã hoá đầu cuối.'
      : 'End-to-end encryption is off for this chat.';
  String get e2eeEnable => isVi ? 'Bật E2EE' : 'Enable E2EE';
  String get e2eeDisable => isVi ? 'Tắt E2EE' : 'Disable E2EE';
  String get e2eeSafetyNumber =>
      isVi ? 'Mã xác minh (Safety number)' : 'Safety number';
  String get e2eeSafetyUnavailable => isVi
      ? 'Cả hai người cần có khoá mã hoá để hiển thị mã xác minh.'
      : 'Both users need an active encryption key to show a safety number.';

  // Friends
  String get segFriends => isVi ? 'Bạn' : 'Friends';
  String get segRequests => isVi ? 'Lời mời' : 'Requests';
  String get segFind => isVi ? 'Tìm' : 'Find';
  String get segBlocked => isVi ? 'Chặn' : 'Blocked';
  String get noFriends => isVi ? 'Chưa có bạn bè nào' : 'No friends yet';
  String get noFriendsHint => isVi
      ? 'Tìm kiếm theo tên người dùng để kết bạn.'
      : 'Search by username to connect with friends.';
  String get incoming => isVi ? 'Lời mời đến' : 'Incoming';
  String get outgoing => isVi ? 'Đã gửi' : 'Sent';
  String get noIncoming =>
      isVi ? 'Không có lời mời đến.' : 'No incoming requests.';
  String get noOutgoing =>
      isVi ? 'Không có lời mời đã gửi.' : 'No sent requests.';
  String get searchUsersHint =>
      isVi ? 'Tìm tên hoặc @username…' : 'Search name or @username…';
  String get noBlocked =>
      isVi ? 'Không có người dùng nào bị chặn.' : 'No blocked users.';
  String get messageAction => isVi ? 'Nhắn tin' : 'Message';
  String get removeFriend => isVi ? 'Hủy kết bạn' : 'Remove friend';
  String get block => isVi ? 'Chặn' : 'Block';
  String get unblock => isVi ? 'Bỏ chặn' : 'Unblock';
  String get accept => isVi ? 'Chấp nhận' : 'Accept';
  String get add => isVi ? 'Thêm' : 'Add';
  String get pending => isVi ? 'Đang chờ' : 'Pending';

  // Settings
  String get appearance => isVi ? 'Giao diện' : 'Appearance';
  String get theme => isVi ? 'Chế độ màu' : 'Theme';
  String get themeSystem => isVi ? 'Hệ thống' : 'System';
  String get themeLight => isVi ? 'Sáng' : 'Light';
  String get themeDark => isVi ? 'Tối' : 'Dark';
  String get accentColor => isVi ? 'Màu nhấn' : 'Accent color';
  String get language => isVi ? 'Ngôn ngữ' : 'Language';
  String get uploadPhoto => isVi ? 'Tải ảnh đại diện' : 'Upload photo';
  String get removePhoto => isVi ? 'Xóa ảnh đại diện' : 'Remove photo';
  String get editProfile => isVi ? 'Sửa hồ sơ' : 'Edit profile';
  String get viewProfile => isVi ? 'Xem trang hồ sơ' : 'View profile';
  String get bio => isVi ? 'Giới thiệu (Bio)' : 'Bio';
  String get customStatus => isVi ? 'Trạng thái tùy chỉnh' : 'Custom status';
  String get bannerImage => isVi ? 'Ảnh bìa' : 'Banner image';
  String get uploadBanner => isVi ? 'Tải ảnh bìa lên' : 'Upload banner';
  String get removeBanner => isVi ? 'Xóa ảnh bìa' : 'Remove banner';
  String get about => isVi ? 'Giới thiệu' : 'About';
  String get memberSince => isVi ? 'Tham gia từ' : 'Member since';
  String get friendsSince => isVi ? 'Là bạn bè từ' : 'Friends since';
  String get mutualFriends => isVi ? 'Bạn chung' : 'Mutual friends';
  String get mutualGroups => isVi ? 'Nhóm chung' : 'Mutual groups';
  String get noMutualFriends =>
      isVi ? 'Chưa có bạn chung.' : 'No mutual friends yet.';
  String get noMutualGroups =>
      isVi ? 'Chưa có nhóm chung.' : 'No mutual groups yet.';
  String get profileUnavailable =>
      isVi ? 'Không thể xem hồ sơ này.' : 'This profile is unavailable.';
  String get addFriend => isVi ? 'Kết bạn' : 'Add friend';
  String get cancelRequest => isVi ? 'Hủy lời mời' : 'Cancel request';
  String get notifications => isVi ? 'Thông báo' : 'Notifications';
  String get notifMessages =>
      isVi ? 'Thông báo tin nhắn' : 'Message notifications';
  String get notifRequests =>
      isVi ? 'Thông báo lời mời kết bạn' : 'Friend request notifications';
  String get notifCalls => isVi ? 'Thông báo cuộc gọi' : 'Call notifications';
  String get notifSound => isVi ? 'Âm thanh thông báo' : 'Notification sound';
  String get notifPreview =>
      isVi ? 'Hiện xem trước tin nhắn' : 'Show message previews';
  String get privacy => isVi ? 'Quyền riêng tư' : 'Privacy';
  String get privDiscoverable =>
      isVi ? 'Cho phép tìm thấy' : 'Discoverable in search';
  String get privRequests =>
      isVi ? 'Nhận lời mời kết bạn' : 'Allow friend requests';
  String get privOnline =>
      isVi ? 'Hiện trạng thái hoạt động' : 'Show online status';
  String get privReceipts => isVi ? 'Xác nhận đã xem' : 'Read receipts';
  String get privTyping =>
      isVi ? 'Hiện trạng thái đang nhập' : 'Show typing indicators';
  String get privAvatar => isVi ? 'Hiển thị ảnh đại diện' : 'Avatar visibility';
  String get privCalls => isVi ? 'Cuộc gọi đến' : 'Incoming calls';
  String get privGroupInvites =>
      isVi ? 'Lời mời vào nhóm' : 'Group invitations';
  String get optionEveryone => isVi ? 'Mọi người' : 'Everyone';
  String get optionFriends => isVi ? 'Bạn bè' : 'Friends';
  String get optionNobody => isVi ? 'Không ai cả' : 'Nobody';
  String get activeSessions =>
      isVi ? 'Phiên đang hoạt động' : 'Active sessions';
  String get revoke => isVi ? 'Thu hồi' : 'Revoke';
  String get revokeOthers =>
      isVi ? 'Đăng xuất thiết bị khác' : 'Sign out other devices';
  String get revokedOthers =>
      isVi ? 'Đã đăng xuất các thiết bị khác.' : 'Other devices signed out.';
  String get changePassword => isVi ? 'Đổi mật khẩu' : 'Change password';
  String get currentPassword => isVi ? 'Mật khẩu hiện tại' : 'Current password';
  String get newPassword => isVi ? 'Mật khẩu mới' : 'New password';
  String get passwordHint =>
      isVi ? 'Dùng 15–128 ký tự.' : 'Use 15–128 characters.';
  String get passwordUpdated => isVi
      ? 'Đã đổi mật khẩu và đăng xuất các thiết bị khác.'
      : 'Password updated and other devices signed out.';
  String get email => isVi ? 'Email' : 'Email';
  String get emailOptional => isVi ? 'Email (tùy chọn)' : 'Email (optional)';
  String get emailHelper => isVi
      ? 'Tùy chọn. Dùng để xác thực, khôi phục mật khẩu và cảnh báo.'
      : 'Optional. For verification, password recovery, and alerts.';
  String get forgotPassword => isVi ? 'Quên mật khẩu?' : 'Forgot password?';
  String get resetPassword => isVi ? 'Đặt lại mật khẩu' : 'Reset password';
  String get sendResetCode => isVi ? 'Gửi mã đặt lại' : 'Send reset code';
  String get resetCodeSent => isVi
      ? 'Nếu có tài khoản đã xác thực khớp email đó, mã 6 số đã được gửi.'
      : 'If a verified account matches that email, a 6-digit code has been sent.';
  String get otpCode => isVi ? 'Mã xác thực 6 số' : '6-digit code';
  String get resendCode => isVi ? 'Gửi lại mã' : 'Resend code';
  String get verify => isVi ? 'Xác thực' : 'Verify';
  String get emailAndAlerts =>
      isVi ? 'Email & cảnh báo bảo mật' : 'Email & security alerts';
  String get verified => isVi ? 'Đã xác thực' : 'Verified';
  String get unverified => isVi ? 'Chưa xác thực' : 'Unverified';
  String get notSet => isVi ? 'Chưa thiết lập' : 'Not set';
  String get setEmail => isVi ? 'Lưu email' : 'Save email';
  String get removeEmail => isVi ? 'Gỡ email' : 'Remove email';
  String get emailUpdated => isVi
      ? 'Đã lưu email. Nhập mã 6 số đã gửi tới hộp thư của bạn.'
      : 'Email saved. Enter the 6-digit code sent to your inbox.';
  String get emailRemoved => isVi ? 'Đã gỡ email.' : 'Email removed.';
  String get emailVerifiedMsg =>
      isVi ? 'Đã xác thực email.' : 'Email verified.';
  String get codeResent =>
      isVi ? 'Đã gửi lại mã xác thực.' : 'Verification code sent.';
  String get securityAlerts =>
      isVi ? 'Email cảnh báo bảo mật' : 'Security alert emails';
  String get securityAlertsHint => isVi
      ? 'Thông báo khi đăng nhập thiết bị mới hoặc đổi mật khẩu.'
      : 'Alert on new-device sign-ins and password changes.';
  String get passwordResetSuccess => isVi
      ? 'Đã đặt lại mật khẩu. Hãy đăng nhập lại.'
      : 'Password reset. Sign in with your new password.';
  String get signOut => isVi ? 'Đăng xuất' : 'Sign out';

  // Calls
  String get incomingVoiceCall =>
      isVi ? 'Cuộc gọi thoại đến…' : 'Incoming voice call…';
  String get incomingVideoCall =>
      isVi ? 'Cuộc gọi video đến…' : 'Incoming video call…';
  String get calling => isVi ? 'Đang gọi…' : 'Calling…';
  String get connecting => isVi ? 'Đang kết nối…' : 'Connecting…';
  String get reconnectingCall => isVi ? 'Đang kết nối lại…' : 'Reconnecting…';
  String get callEnded => isVi ? 'Cuộc gọi đã kết thúc' : 'Call ended';
  String get decline => isVi ? 'Từ chối' : 'Decline';
  String get muteMic => isVi ? 'Tắt mic' : 'Mute';
  String get unmuteMic => isVi ? 'Bật mic' : 'Unmute';
  String get speaker => isVi ? 'Loa' : 'Speaker';
  String get camera => isVi ? 'Camera' : 'Camera';
  String get flipCamera => isVi ? 'Đổi cam' : 'Flip';
  String get endCall => isVi ? 'Kết thúc' : 'End';
  String get returnToCall =>
      isVi ? 'Chạm để quay lại cuộc gọi' : 'Tap to return to call';
  String get peerMuted => isVi ? 'Đối phương đang tắt mic' : 'Muted';
  String get micPermissionDenied => isVi
      ? 'Cần cấp quyền micro (và camera cho cuộc gọi video).'
      : 'Microphone permission (and camera for video calls) is required.';
  String get snakeOpen => isVi ? 'Chơi rắn săn mồi' : 'Play Snake';
  String get snakeTitle => isVi ? 'Rắn săn mồi' : 'Snake';
  String get snakeScore => isVi ? 'Điểm' : 'Score';
  String get snakeBest => isVi ? 'Kỷ lục' : 'Best';
  String get snakePause => isVi ? 'Tạm dừng' : 'Pause';
  String get snakeResume => isVi ? 'Tiếp tục' : 'Resume';
  String get snakeClose => isVi ? 'Đóng game' : 'Close game';
  String get snakeGameOver => isVi ? 'Thua rồi' : 'Game over';
  String get snakePlayAgain => isVi ? 'Chơi lại' : 'Play again';
  String get snakeSwipeHint =>
      isVi ? 'Vuốt để di chuyển con rắn' : 'Swipe to move the snake';
  String get snakeSpeed => isVi ? 'Đổi tốc độ' : 'Change speed';
  String get avatar => isVi ? 'Mặt nạ' : 'Avatar';
  String get avatarTitle => isVi ? 'Mặt nạ khuôn mặt' : 'Face avatar';
  String get avatarOff => isVi ? 'Tắt' : 'Off';
  String get avatarVeil => isVi ? 'Mặt nạ Veil' : 'Veil Mask';
  String get avatarFox => isVi ? 'Cáo' : 'Fox';
  String get avatarCat => isVi ? 'Mèo' : 'Cat';
  String get avatarRobot => isVi ? 'Robot' : 'Robot';
  String get avatarDog => isVi ? 'Chó' : 'Dog';
  String get avatarChicken => isVi ? 'Gà' : 'Chicken';
  String get avatarCow => isVi ? 'Bò' : 'Cow';
  String get avatarHint => isVi
      ? 'Xử lý hoàn toàn trên máy của bạn'
      : 'Processed locally on your device';

  // AI Integration (M8)
  String get aiSettingsTitle => isVi ? 'AI & Quyền riêng tư' : 'AI & Privacy';
  String get aiProviderLocal =>
      isVi ? 'Chạy nội bộ' : 'Local runtime';
  String get aiProviderExternal =>
      isVi ? 'Nhà cung cấp ngoài' : 'External provider';
  String get aiServerDisabled => isVi
      ? 'Tính năng AI hiện đang tắt trên máy chủ.'
      : 'AI features are disabled on this server.';
  String get aiConsentMaster =>
      isVi ? 'Cho phép xử lý bằng AI' : 'Allow AI processing';
  String get aiConsentMasterHint => isVi
      ? 'Luôn loại trừ các cuộc trò chuyện mã hoá đầu cuối (E2EE).'
      : 'End-to-end encrypted chats are always excluded.';
  String get aiConsentTranslation =>
      isVi ? 'Dịch tin nhắn' : 'Message translation';
  String get aiConsentSummarization =>
      isVi ? 'Tóm tắt hội thoại' : 'Conversation summarization';
  String get aiConsentAssistant => isVi ? 'Trợ lý AI' : 'AI assistant';
  String get aiE2eeNote => isVi
      ? 'Dịch và tóm tắt bị tắt trong đoạn chat E2EE.'
      : 'Translation and summarization are disabled in E2EE chats.';
  String get aiTranslate => isVi ? 'Dịch tin nhắn' : 'Translate';
  String get aiTranslating => isVi ? 'Đang dịch…' : 'Translating…';
  String get aiHideTranslation => isVi ? 'Ẩn bản dịch' : 'Hide translation';
  String get aiSummarize => isVi ? 'Tóm tắt' : 'Summarize';
  String get aiSummarizing => isVi ? 'Đang tóm tắt…' : 'Summarizing…';
  String get aiSummaryTitle => isVi ? 'Tóm tắt hội thoại' : 'Conversation summary';
  String get aiSummaryE2eeDisabled => isVi
      ? 'Không hỗ trợ tóm tắt đoạn chat mã hoá đầu cuối.'
      : 'Summarization is disabled for E2EE chats.';
  String get aiSummaryConsentDisabled => isVi
      ? 'Hãy bật Tóm tắt hội thoại trong Cài đặt trước.'
      : 'Enable AI summarization in Settings first.';
  String get aiAssistantTitle => isVi ? 'Trợ lý AI Veil' : 'Veil AI Assistant';
  String get aiAssistantSubtitle => isVi
      ? 'Phiên tạm thời — không lưu trên máy chủ.'
      : 'Ephemeral session — nothing stored on server.';
  String get aiAssistantClear => isVi ? 'Xoá' : 'Clear';
  String get aiAssistantPlaceholder =>
      isVi ? 'Hỏi bất cứ điều gì…' : 'Ask anything…';
  String get aiAssistantEmpty => isVi
      ? 'Bắt đầu cuộc trò chuyện tạm thời. Nội dung mất khi bạn rời màn hình.'
      : 'Start a temporary chat. Messages clear when you leave this screen.';
  String get aiAssistantDisabledHint => isVi
      ? 'Hãy bật AI và Trợ lý AI trong Cài đặt → Quyền riêng tư.'
      : 'Enable AI and the AI assistant in Settings → Privacy.';
}
