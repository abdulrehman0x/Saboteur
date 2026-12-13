// Calls Gemini REST API (gemini-3.5-flash-lite) once per round with the API key kept strictly in headers and RAM.
const GEMINI_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent';
const GEMINI_TIMEOUT_MS = 8000;

function numberLines(source) {
  return source
    .split('\n')
    .map((line, index) => `${index + 1}: ${line}`)
    .join('\n');
}

export async function fetchGeminiBugCandidates({
  apiKey,
  source,
  inputsText,
  difficulty,
  language = 'python',
}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
  const langLabel =
    language === 'cpp' ? 'C++' : language === 'javascript' ? 'JavaScript' : 'Python';

  const systemText = [
    `You generate realistic student ${langLabel} mistakes for debugging practice.`,
    'Return exactly 6 candidate single-line bugs on distinct lines as a JSON array.',
    'Focus on realistic mistakes: wrong variable, wrong start value, early return, or wrong condition.',
    language === 'cpp'
      ? 'Rules: code must still compile cleanly with no syntax/type errors and no comment-only changes.'
      : 'Rules: no syntax errors, no new imports, no file/eval calls, no comment-only changes.',
    'Each item must give 1-based line, exact original substring on that line, single-line replacement, and a short explanation.',
  ].join(' ');

  const userText = [
    `Language: ${langLabel}`,
    `Difficulty: ${difficulty}`,
    '',
    `${langLabel} source (with 1-based line numbers):`,
    numberLines(source),
    '',
    'Stdin test blocks (separated by ---):',
    inputsText.trim() ? inputsText : '(no stdin; runs once)',
  ].join('\n');

  const body = {
    systemInstruction: {
      parts: [{ text: systemText }],
    },
    contents: [
      {
        parts: [{ text: userText }],
      },
    ],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            line: { type: 'INTEGER' },
            original: { type: 'STRING' },
            replacement: { type: 'STRING' },
            explanation: { type: 'STRING' },
          },
          required: ['line', 'original', 'replacement', 'explanation'],
        },
      },
    },
  };

  try {
    const response = await fetch(GEMINI_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    if (!response.ok) {
      if (response.status === 400 || response.status === 401 || response.status === 403) {
        return {
          ok: false,
          reason: `Gemini API key rejected (HTTP ${response.status}).`,
        };
      }
      if (response.status === 429) {
        return {
          ok: false,
          reason: 'Gemini rate limit reached (HTTP 429).',
        };
      }
      return {
        ok: false,
        reason: `Gemini request failed (HTTP ${response.status}).`,
      };
    }

    const data = await response.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (typeof rawText !== 'string' || !rawText.trim()) {
      return {
        ok: false,
        reason: 'Gemini returned an empty response.',
      };
    }

    const candidates = JSON.parse(rawText);
    if (!Array.isArray(candidates)) {
      return {
        ok: false,
        reason: 'Gemini did not return a JSON array.',
      };
    }

    return { ok: true, candidates };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return {
        ok: false,
        reason: 'Gemini timed out after 8 seconds.',
      };
    }
    return {
      ok: false,
      reason: 'Gemini network or parse error.',
    };
  } finally {
    clearTimeout(timer);
  }
}
