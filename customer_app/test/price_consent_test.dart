import 'package:customer_app/modules/vendors/booking_recovery.dart';
import 'package:customer_app/modules/vendors/price_consent.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('preview recovery during send shows price and does not submit', () {
    final gate = PriceConsentGate();
    var creates = 0;
    final first = gate.maySubmitAfterPreview(
      hadSeenBeforePress: false,
      previewOk: true,
      changed: false,
    );
    if (first) creates += 1;
    expect(first, isFalse);
    expect(creates, 0);
    expect(gate.seen, isTrue);

    final second = gate.maySubmitAfterPreview(
      hadSeenBeforePress: true,
      previewOk: true,
      changed: false,
    );
    if (second) creates += 1;
    expect(second, isTrue);
    expect(creates, 1);
  });

  test('late preview for old guests is ignored after inputs change', () {
    final gate = PriceConsentGate();
    final first = gate.beginPreview();
    final second = gate.beginPreview();
    expect(gate.accepts(first), isFalse);
    expect(gate.accepts(second), isTrue);
  });

  test('second price change still requires a new confirmation', () {
    final gate = PriceConsentGate();
    gate.markSeen();
    expect(
      gate.maySubmitAfterPreview(hadSeenBeforePress: true, previewOk: true, changed: true),
      isFalse,
    );
    expect(
      gate.maySubmitAfterPreview(hadSeenBeforePress: true, previewOk: true, changed: false),
      isTrue,
    );
  });

  test('failed preview then recovered preview still waits for a later confirm', () {
    final gate = PriceConsentGate();
    var creates = 0;
    gate.invalidate();
    final recoveredDuringSend = gate.maySubmitAfterPreview(
      hadSeenBeforePress: false,
      previewOk: true,
      changed: false,
    );
    if (recoveredDuringSend) creates += 1;
    expect(creates, 0);
    expect(gate.seen, isTrue);
  });

  test('same guest total with a different service split is not the same booking', () {
    final draft = {
      'vendorId': 'v1',
      'offerId': 'o1',
      'eventDate': '2026-12-30',
      'eventTime': '18:00',
      'guestsCount': 8,
      'addressId': 'a1',
      'eventType': 'wedding',
      'notes': '',
      'quotedAmount': 1500,
      'services': [
        {'serviceType': 'buffet', 'guestsCount': 5},
        {'serviceType': 'staff', 'guestsCount': 3},
      ],
    };
    final recovered = {
      'vendorId': 'v1',
      'offerId': 'o1',
      'eventDate': '2026-12-30',
      'eventTime': '18:00',
      'guestsCount': 8,
      'addressId': 'a1',
      'eventType': 'wedding',
      'notes': '',
      'quotedAmount': 1500,
      'services': [
        {'serviceType': 'staff', 'guestsCount': 5},
        {'serviceType': 'buffet', 'guestsCount': 3},
      ],
    };
    expect(privateBookingMatchesDraft(recovered, draft), isFalse);
    expect(
      privateBookingMatchesDraft({
        ...recovered,
        'services': [
          {'serviceType': 'staff', 'guestsCount': 3},
          {'serviceType': 'buffet', 'guestsCount': 5},
        ],
      }, draft),
      isTrue,
    );
  });
}
