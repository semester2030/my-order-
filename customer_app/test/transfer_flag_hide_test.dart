import 'package:customer_app/core/config/app_features.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('disabled transfer hides the service transfer path', () {
    AppFeatures.applyServerFlags(stcEnabled: false, serviceEnabled: true);
    expect(AppFeatures.useStcBankMobileTransfer, isFalse);
    AppFeatures.applyServerFlags(stcEnabled: true, serviceEnabled: true);
    expect(AppFeatures.useStcBankMobileTransfer, isTrue);
  });
}
