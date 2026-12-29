import 'package:flutter/material.dart';

class ProviderRequestTitle extends StatelessWidget {
  const ProviderRequestTitle({super.key, required this.label, required this.icon});
  final String label;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Row(mainAxisSize: MainAxisSize.min, children: [
      CircleAvatar(radius: 17, backgroundColor: theme.colorScheme.primaryContainer,
        child: Icon(icon, size: 19, color: theme.colorScheme.onPrimaryContainer)),
      const SizedBox(width: 8),
      Flexible(child: Text(label, overflow: TextOverflow.ellipsis,
        style: theme.textTheme.titleLarge)),
    ]);
  }
}
