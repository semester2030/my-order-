import 'package:flutter/material.dart';

import '../../shared/enums/provider_category.dart';

IconData providerCategoryIcon(ProviderCategory? category) => switch (category) {
  ProviderCategory.homeCooking => Icons.soup_kitchen_outlined,
  ProviderCategory.popularCooking => Icons.restaurant_outlined,
  ProviderCategory.grilling => Icons.outdoor_grill_outlined,
  ProviderCategory.privateEvents => Icons.celebration_outlined,
  null => Icons.storefront_outlined,
};

/// Uses the same category values as the vendor registration API.
class ProviderCategoryPicker extends StatelessWidget {
  const ProviderCategoryPicker({super.key, this.value, required this.onChanged});
  final String? value;
  final ValueChanged<String> onChanged;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return FormField<String>(
      initialValue: value,
      validator: (v) => ProviderCategory.fromString(v) == null ? 'اختر نوع الخدمة' : null,
      builder: (field) => Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text('نوع الخدمة', style: theme.textTheme.titleMedium),
          const SizedBox(height: 8),
          Wrap(spacing: 8, runSpacing: 8, children: [
            for (final type in ProviderCategory.values)
              ChoiceChip(
                avatar: Icon(providerCategoryIcon(type), size: 19),
                label: Text(type.labelAr),
                selected: value == type.value,
                onSelected: (_) {
                  field.didChange(type.value);
                  onChanged(type.value);
                },
              ),
          ]),
          if (field.hasError)
            Text(field.errorText!, style: TextStyle(color: theme.colorScheme.error)),
        ],
      ),
    );
  }
}
