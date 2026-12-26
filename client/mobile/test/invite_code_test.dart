import 'package:flutter_test/flutter_test.dart';
import 'package:veil/core/veil_api_client.dart';

void main() {
  group('VeilApiClient.extractInviteCode', () {
    test('returns bare invite code', () {
      expect(VeilApiClient.extractInviteCode('AbC123_-'), 'AbC123_-');
    });

    test('extracts code from full HTTP/HTTPS invite URL', () {
      expect(
        VeilApiClient.extractInviteCode('https://veil.app/invite/AbC123_-'),
        'AbC123_-',
      );
    });

    test('handles trailing slash and query parameters', () {
      expect(
        VeilApiClient.extractInviteCode(
          'http://100.119.240.6:4200/invite/AbC123_-/?ref=qr',
        ),
        'AbC123_-',
      );
    });

    test('trims whitespace and returns empty for blank input', () {
      expect(VeilApiClient.extractInviteCode('  /AbC123_-/  '), 'AbC123_-');
      expect(VeilApiClient.extractInviteCode('   '), '');
    });
  });
}
