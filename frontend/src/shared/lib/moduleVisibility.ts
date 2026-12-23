export type ModuleVisibilityKey = 'qc' | 'anomaly' | 'predictions' | 'crmNodes' | 'chat' | 'telegramBots' | 'callPins' | 'transcription';
export type VisibilityLevel = 1 | 2 | 3;

/**
 * Resolves effective 3-level module visibility (1: Hidden, 2: Locked Teaser, 3: Active):
 * - admin always gets 3.
 * - non-admin gets 3 only when (requiresAi -> aiEnabled) and module is enabled and raw visibility === 3;
 *   otherwise 2 only if raw visibility === 2 (locked teaser without data), else 1 (hidden).
 */
export function resolveModuleVisibility(
  role: string | null | undefined,
  accountObj: Record<string, any> | null | undefined,
  moduleKey: ModuleVisibilityKey,
  requiresAi = true
): VisibilityLevel {
  if (role === 'admin') return 3;
  if (!accountObj) return 1;

  const isModuleEnabled = Boolean(accountObj[`${moduleKey}Enabled`]);
  const aiEnabled = Boolean(accountObj.aiEnabled);
  const enabled = isModuleEnabled && (!requiresAi || aiEnabled);

  const rawVisRaw = accountObj[`${moduleKey}Visibility`];
  const rawVis = rawVisRaw != null ? Number(rawVisRaw) : isModuleEnabled ? 3 : 1;

  if (enabled && rawVis === 3) return 3;
  if (rawVis === 2) return 2;
  return 1;
}
