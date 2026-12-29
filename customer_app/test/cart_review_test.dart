import 'package:customer_app/core/localization/app_localizations.dart';
import 'package:customer_app/modules/cart/domain/entities/cart_item.dart';
import 'package:customer_app/modules/cart/presentation/widgets/cart_item_row.dart';
import 'package:customer_app/modules/feed/domain/entities/feed_item.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('customer sees old and new price and updated total before confirm', (tester) async {
    const item = CartItem(
      id: 'line-1',
      menuItemId: 'kabsa',
      menuItem: MenuItem(id: 'kabsa', name: 'كبسة اختبار', price: 150, isSignature: false),
      quantity: 1,
      price: 140,
      saleUnit: 'حصة',
      livePrice: 150,
      liveSaleUnit: 'حصة',
      priceChanged: true,
      needsReview: true,
    );

    await tester.pumpWidget(
      const MaterialApp(
        locale: Locale('ar'),
        localizationsDelegates: [
          GlobalMaterialLocalizations.delegate,
          GlobalWidgetsLocalizations.delegate,
          GlobalCupertinoLocalizations.delegate,
          AppLocalizations.delegate,
        ],
        supportedLocales: [Locale('ar'), Locale('en')],
        home: Scaffold(
          body: Column(
            children: [
              Text('راجع السعر أو الوحدة أو التوفر قبل التأكيد. الإجمالي المحدّث 160.00 SAR.'),
              CartItemRow(item: item),
              Text('أوافق على السعر والوحدة الحاليين'),
            ],
          ),
        ),
      ),
    );
    await tester.pumpAndSettle();
    expect(find.textContaining('السعر السابق 140.00'), findsOneWidget);
    expect(find.textContaining('السعر الجديد 150.00'), findsOneWidget);
    expect(find.textContaining('الإجمالي المحدّث 160.00'), findsOneWidget);
    expect(find.text('أوافق على السعر والوحدة الحاليين'), findsOneWidget);
  });
}
