/// بوابة موافقة السعر: المعاينة تُعرض أولًا، والتأكيد خطوة لاحقة.
class PriceConsentGate {
  bool seen = false;
  bool awaitingConfirm = false;
  int _token = 0;

  int beginPreview() => ++_token;

  bool accepts(int token) => token == _token;

  void markSeen() {
    seen = true;
  }

  void invalidate() {
    seen = false;
    awaitingConfirm = true;
  }

  /// يعيد true فقط إذا رأى العميل الشروط الحالية ثم أكّدها.
  /// تعافي المعاينة داخل ضغطة الإرسال يعرض السعر ولا يرسل الحجز.
  bool maySubmitAfterPreview({
    required bool hadSeenBeforePress,
    required bool previewOk,
    required bool changed,
  }) {
    if (!previewOk) {
      awaitingConfirm = true;
      return false;
    }
    if (!hadSeenBeforePress || changed || awaitingConfirm) {
      seen = true;
      awaitingConfirm = false;
      return false;
    }
    return true;
  }
}
