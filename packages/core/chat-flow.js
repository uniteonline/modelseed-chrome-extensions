/**
 * Small, testable orchestration for browser chat turns. The page is optional;
 * when it is requested but cannot be read, do not send an empty-context request.
 */

export function classifyPageAccess(tab, verdict) {
  if (verdict?.reason === 'privacy_152fz') {
    return { allowed: false, reason: 'privacy_152fz' };
  }
  if (!tab?.id || !tab?.url || verdict?.reason === 'empty_url') {
    return { allowed: false, reason: 'permission_required' };
  }
  if (verdict?.blocked) {
    return { allowed: false, reason: 'unsupported_page' };
  }
  return { allowed: true, reason: null };
}

export async function executeChatTurn({
  userPrompt,
  history = [],
  attachPage = false,
  overrideSelection = '',
  systemPrompt,
  readPageContext,
  request,
  onReady,
}) {
  let pageContext = '';
  if (attachPage) {
    const page = await readPageContext?.({ overrideSelection });
    if (!page?.ok || !String(page.context || '').trim()) {
      return { sent: false, reason: page?.reason || 'page_context_unavailable' };
    }
    pageContext = String(page.context).trim();
  }

  const systemContent = pageContext
    ? `${systemPrompt}\n\nWeb page context supplied by the user:\n${pageContext}`
    : systemPrompt;
  const messages = [
    { role: 'system', content: systemContent },
    ...[...history, { role: 'user', content: userPrompt }].slice(-10),
  ];

  onReady?.({ messages, pageContext });
  const response = await request({ messages });
  return { sent: true, messages, pageContext, response };
}
