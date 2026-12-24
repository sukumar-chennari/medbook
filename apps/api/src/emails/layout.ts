// The look every email shares: the same ink, grey and rounded shapes as the web app.
//
// Emails are not web pages. Many mail programs ignore <style>, flexbox and SVG, so the layout is an
// old-fashioned table and every element carries its own style. The <style> block only adds a dark
// version for the programs that understand it; the others show the light one.

// A name like "<b>Ravi" must be shown as text, never run as HTML.
export function escapeHtml(text: string): string {
  const codes: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };
  return text.replace(/[&<>"']/g, (char) => codes[char]);
}

interface Layout {
  preview: string; // the grey line an inbox shows after the subject
  title: string;
  intro: string;
  // The one thing to remember, in the dark card.
  card?: { label: string; big: string; small: string };
  button: { label: string; url: string };
  outro: string;
}

const FONT = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,sans-serif";
const INK = '#0d0f12';
const SOFT = '#5c6470';

export function layout({ preview, title, intro, card, button, outro }: Layout) {
  const e = escapeHtml;
  const paragraph = (text: string, style: string) =>
    `<p class="soft" style="margin:0;${FONT};font-size:16px;line-height:1.55;color:${SOFT};${style}">${e(text)}</p>`;

  const cardHtml = card
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:28px"><tr>
<td class="card" style="border-radius:16px;background:${INK};padding:24px;${FONT};color:#ffffff">
<div style="font-size:15px;opacity:.75">${e(card.label)}</div>
<div style="margin-top:4px;font-size:28px;line-height:1.2;font-weight:600;letter-spacing:-.02em">${e(card.big)}</div>
<div style="margin-top:8px;font-size:16px">${e(card.small)}</div>
</td></tr></table>`
    : '';

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<meta name="color-scheme" content="light dark">
<title>${e(title)}</title>
<style>
@media (prefers-color-scheme: dark) {
  .page { background: #0e1114 !important }
  .ink { color: #eef1f4 !important }
  .soft { color: #9ca5b1 !important }
  .card, .button { background: #eef1f4 !important; color: #0e1114 !important }
  .foot { border-color: #272c33 !important }
}
</style>
</head>
<body class="page" style="margin:0;background:#ffffff">
<div style="display:none;max-height:0;overflow:hidden">${e(preview)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 20px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;text-align:left"><tr><td>
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td class="card" width="28" height="28" align="center" style="border-radius:8px;background:${INK};color:#ffffff;${FONT};font-size:20px;line-height:28px;font-weight:700">+</td>
<td class="ink" style="padding-left:9px;${FONT};font-size:18px;font-weight:600;letter-spacing:-.02em;color:${INK}">MedBook</td>
</tr></table>
<h1 class="ink" style="margin:36px 0 10px;${FONT};font-size:26px;line-height:1.2;font-weight:600;letter-spacing:-.03em;color:${INK}">${e(title)}</h1>
${paragraph(intro, '')}
${cardHtml}
<table role="presentation" cellpadding="0" cellspacing="0" style="margin-top:28px"><tr>
<td class="button" style="border-radius:10px;background:${INK}"><a class="button" href="${e(button.url)}" style="display:inline-block;border-radius:10px;padding:13px 22px;${FONT};font-size:16px;font-weight:500;color:#ffffff;text-decoration:none">${e(button.label)}</a></td>
</tr></table>
<div class="foot" style="margin-top:32px;border-top:1px solid #e6e8eb;padding-top:20px">${paragraph(outro, 'font-size:14px')}</div>
</td></tr></table>
</td></tr></table>
</body>
</html>`;

  const text = [
    title,
    intro,
    ...(card ? [[card.label, card.big, card.small].join('\n')] : []),
    `${button.label}: ${button.url}`,
    outro,
  ].join('\n\n');

  return { html, text };
}
