// Small server function (Vercel) that keeps the AI key off the page.
const MODEL = process.env.AI_MODEL || 'nvidia/nemotron-3-ultra-550b-a55b:free';
export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: { message: 'POST only' } });
  const key = process.env.OPENROUTER_API_KEY, { messages, tools } = req.body || {};
  if (!key) return res.status(503).json({ error: { message: 'no AI key on the server' } });
  if (!Array.isArray(messages) || messages.length > 30 || JSON.stringify(req.body).length > 60000) return res.status(400).json({ error: { message: 'bad request' } });
  try {
    const r = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(50000),
      body: JSON.stringify({ model: MODEL, messages, tools, temperature: 0.2, max_tokens: 1200 }),
    });
    res.status(r.status).json(await r.json());
  } catch { res.status(504).json({ error: { message: 'the AI service did not answer' } }); }
}
export const config = { maxDuration: 60 };
