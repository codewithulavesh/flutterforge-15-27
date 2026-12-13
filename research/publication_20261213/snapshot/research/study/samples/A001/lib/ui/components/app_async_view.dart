import 'package:flutter/material.dart';

import 'app_empty_state.dart';

/// Uniform loading / error / empty gate used by every data-bound screen.
///
/// Pages decide when a state applies; this widget only presents it. Keeping the
/// gate in one place means retry behaviour, spacing and semantics are identical
/// across the app.
class AppAsyncView extends StatelessWidget {
  const AppAsyncView({
    super.key,
    required this.child,
    this.isLoading = false,
    this.error,
    this.onRetry,
    this.isEmpty = false,
    this.emptyIcon = Icons.inbox_outlined,
    this.emptyTitle = 'Nothing here yet',
    this.emptyMessage,
    this.emptyAction,
  });

  /// Content shown when no state gate is active.
  final Widget child;

  /// Initial load in progress (usually `isLoading && items.isEmpty`).
  final bool isLoading;

  /// Human readable failure message. Rendered as a retryable card.
  final String? error;

  /// Called when the user taps "Try again".
  final Future<void> Function()? onRetry;

  /// True when the request succeeded but produced no rows.
  final bool isEmpty;

  final IconData emptyIcon;
  final String emptyTitle;
  final String? emptyMessage;

  /// Optional primary action for the empty state, e.g. "New note".
  final Widget? emptyAction;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    if (isLoading) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.all(24),
          child: CircularProgressIndicator(),
        ),
      );
    }
    if (error != null) {
      return SingleChildScrollView(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.all(24),
        child: Center(
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 480),
            child: Card(
              child: Padding(
                padding: const EdgeInsets.all(24),
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Icon(
                      Icons.error_outline,
                      size: 40,
                      color: theme.colorScheme.error,
                    ),
                    const SizedBox(height: 12),
                    Text(
                      'Something went wrong',
                      style: theme.textTheme.titleMedium,
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 8),
                    Text(
                      error!,
                      style: theme.textTheme.bodyMedium?.copyWith(
                        color: theme.colorScheme.onSurfaceVariant,
                      ),
                      textAlign: TextAlign.center,
                    ),
                    if (onRetry != null) ...<Widget>[
                      const SizedBox(height: 16),
                      FilledButton.icon(
                        onPressed: () {
                          onRetry!();
                        },
                        icon: const Icon(Icons.refresh),
                        label: const Text('Try again'),
                        style: FilledButton.styleFrom(
                          minimumSize: const Size(48, 48),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),
          ),
        ),
      );
    }
    if (isEmpty) {
      return AppEmptyState(
        icon: emptyIcon,
        title: emptyTitle,
        message: emptyMessage,
        action: emptyAction,
      );
    }
    return child;
  }
}
