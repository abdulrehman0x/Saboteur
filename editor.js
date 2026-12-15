// Pinned CDN CodeMirror 6 wrapper with two-color bone syntax theme, empty-state callback, and post-solve markers only.

const CM_STATE_VER = '6.4.1';
const CM_VIEW_VER = '6.28.6';
const CM_LANG_VER = '6.10.2';
const CM_CMD_VER = '6.6.0';
const LEZER_HL_VER = '1.2.0';

const DEPS_STATE_VIEW = `deps=@codemirror/state@${CM_STATE_VER},@codemirror/view@${CM_VIEW_VER}`;
const DEPS_LANG = `${DEPS_STATE_VIEW},@codemirror/language@${CM_LANG_VER},@lezer/highlight@${LEZER_HL_VER}`;

const CDN_URLS = {
  state: `https://esm.sh/@codemirror/state@${CM_STATE_VER}`,
  view: `https://esm.sh/@codemirror/view@${CM_VIEW_VER}?deps=@codemirror/state@${CM_STATE_VER}`,
  commands: `https://esm.sh/@codemirror/commands@${CM_CMD_VER}?${DEPS_STATE_VIEW}`,
  language: `https://esm.sh/@codemirror/language@${CM_LANG_VER}?${DEPS_STATE_VIEW},@lezer/highlight@${LEZER_HL_VER}`,
  highlight: `https://esm.sh/@lezer/highlight@${LEZER_HL_VER}`,
  python: `https://esm.sh/@codemirror/lang-python@6.1.6?${DEPS_LANG}`,
  javascript: `https://esm.sh/@codemirror/lang-javascript@6.2.2?${DEPS_LANG}`,
  cpp: `https://esm.sh/@codemirror/lang-cpp@6.0.2?${DEPS_LANG}`,
};

function cleanPastedCode(rawText, lang) {
  let text = String(rawText ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\uFEFF\u200B-\u200D\u2060]/g, '')
    .replace(/\u00A0/g, ' ');

  // Normalize leading indentation tabs to 4 spaces so mixed tabs/spaces don't break Python/formatting.
  text = text.replace(/^[ \t]+/gm, (indent) => indent.replace(/\t/g, '    '));

  const out = [];
  let inQuote = null;
  let escaped = false;
  let inLineComment = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '\n') {
      inLineComment = false;
      escaped = false;
      inQuote = null;
      out.push(ch);
      continue;
    }
    if (inLineComment) {
      out.push(ch);
      continue;
    }
    if (inQuote) {
      out.push(ch);
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === inQuote) {
        inQuote = null;
      }
      continue;
    }
    if (lang === 'python' && ch === '#') {
      inLineComment = true;
      out.push(ch);
      continue;
    }
    if ((lang === 'javascript' || lang === 'cpp') && ch === '/' && text[i + 1] === '/') {
      inLineComment = true;
      out.push(ch);
      continue;
    }
    if (ch === '\u201C' || ch === '\u201D') {
      out.push('"');
      continue;
    }
    if (ch === '\u2018' || ch === '\u2019') {
      out.push("'");
      continue;
    }
    if (ch === '\u2212' || ch === '\u2013') {
      out.push('-');
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuote = ch;
    }
    out.push(ch);
  }

  return out.join('');
}

export function createCodeEditor(
  container,
  { initialValue = '', language = 'python', onRunTests, onBreakCode, onChange } = {}
) {
  let currentValue = String(initialValue ?? '');
  let currentLang = language;
  let verifiedLines = [];
  let view = null;
  let fallbackTextarea = null;
  let langCompartment = null;
  let langExtensions = {};
  let setVerifiedLinesEffect = null;

  function notifyChange() {
    onChange?.(currentValue);
  }

  function mountFallback() {
    container.innerHTML = '';
    const ta = document.createElement('textarea');
    ta.className = 'editor-fallback';
    ta.spellcheck = false;
    ta.value = currentValue;
    ta.setAttribute('aria-label', 'Source code editor');
    ta.addEventListener('input', () => {
      currentValue = ta.value;
      notifyChange();
    });
    ta.addEventListener('paste', (e) => {
      const pasted = e.clipboardData?.getData('text/plain');
      if (typeof pasted !== 'string') {
        return;
      }
      const cleaned = cleanPastedCode(pasted, currentLang);
      if (cleaned !== pasted) {
        e.preventDefault();
        const start = ta.selectionStart ?? ta.value.length;
        const end = ta.selectionEnd ?? ta.value.length;
        ta.setRangeText(cleaned, start, end, 'end');
        currentValue = ta.value;
        notifyChange();
      }
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        ta.blur();
      } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        onRunTests?.();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'b') {
        e.preventDefault();
        onBreakCode?.();
      }
    });
    container.appendChild(ta);
    fallbackTextarea = ta;
  }

  mountFallback();

  // Upgrade to pinned CodeMirror 6 asynchronously so startup and Pyodide never block on CDN.
  Promise.all([
    import(/* @vite-ignore */ CDN_URLS.state),
    import(/* @vite-ignore */ CDN_URLS.view),
    import(/* @vite-ignore */ CDN_URLS.commands),
    import(/* @vite-ignore */ CDN_URLS.language),
    import(/* @vite-ignore */ CDN_URLS.highlight),
    import(/* @vite-ignore */ CDN_URLS.python),
    import(/* @vite-ignore */ CDN_URLS.javascript),
    import(/* @vite-ignore */ CDN_URLS.cpp),
  ])
    .then(
      ([
        { EditorState, Compartment, StateEffect, StateField, RangeSetBuilder },
        {
          EditorView,
          GutterMarker,
          drawSelection,
          gutter,
          highlightActiveLine,
          keymap,
          lineNumbers,
        },
        { defaultKeymap, history, historyKeymap, indentWithTab },
        { HighlightStyle, syntaxHighlighting, indentOnInput },
        { tags },
        { python },
        { javascript },
        { cpp },
      ]) => {
        langExtensions = {
          python: python(),
          javascript: javascript(),
          cpp: cpp(),
        };
        langCompartment = new Compartment();

        // Obsidian syntax theme matching --code-bg/#1A1814, --code-keyword/#E09F3E, --code-string/#9BC53D, --code-comment/#9C907E.
        const saboteurHighlight = HighlightStyle.define([
          {
            tag: [tags.function(tags.definition(tags.variableName))],
            color: '#E09F3E',
            fontWeight: '700',
          },
          {
            tag: [
              tags.keyword,
              tags.controlKeyword,
              tags.definitionKeyword,
              tags.moduleKeyword,
              tags.operatorKeyword,
              tags.bool,
              tags.null,
            ],
            color: '#E09F3E',
            fontWeight: '700',
          },
          {
            tag: [tags.string, tags.special(tags.string), tags.regexp],
            color: '#9BC53D',
          },
          {
            tag: [tags.comment, tags.lineComment, tags.blockComment],
            color: '#9C907E',
            fontStyle: 'italic',
          },
          {
            tag: [
              tags.number,
              tags.variableName,
              tags.propertyName,
              tags.function(tags.variableName),
              tags.typeName,
              tags.className,
              tags.namespace,
              tags.operator,
              tags.punctuation,
            ],
            color: '#E8E0D0',
          },
        ]);

        const saboteurTheme = EditorView.theme(
          {
            '&': {
              backgroundColor: '#1A1814',
              color: '#E8E0D0',
              height: '100%',
              fontFamily: "'JetBrains Mono', ui-monospace, monospace",
              fontSize: '16px',
              lineHeight: '1.625',
            },
            '.cm-scroller': {
              scrollbarWidth: 'thin',
              scrollbarColor: '#504623 transparent',
            },
            '.cm-scroller::-webkit-scrollbar': {
              width: '6px',
              height: '6px',
            },
            '.cm-scroller::-webkit-scrollbar-track': {
              background: 'transparent',
            },
            '.cm-scroller::-webkit-scrollbar-thumb': {
              background: '#504623',
              borderRadius: '0',
            },
            '.cm-content': {
              padding: '20px 0',
              caretColor: '#E07A00',
            },
            '.cm-line': {
              padding: '0 24px 0 8px',
            },
            '.cm-gutters': {
              backgroundColor: '#1A1814',
              color: '#9C907E',
              borderRight: '0',
              userSelect: 'none',
            },
            '.cm-marker-gutter': {
              width: '4px',
              minWidth: '4px',
            },
            '.cm-marker-gutter .cm-gutterElement': {
              padding: '0',
              width: '4px',
            },
            '.cm-verified-bar': {
              display: 'block',
              width: '4px',
              height: '100%',
              backgroundColor: '#1E6B43',
            },
            '.cm-lineNumbers .cm-gutterElement': {
              color: '#9C907E',
              fontSize: '12px',
              textAlign: 'right',
              padding: '0 18px 0 16px',
              minWidth: '52px',
            },
            '.cm-activeLine': {
              backgroundColor: 'rgba(232, 224, 208, 0.05)',
            },
            '.cm-cursor, .cm-dropCursor': {
              borderLeft: '2px solid #E07A00',
            },
            '&.cm-focused': {
              outline: '2px solid #E07A00',
              outlineOffset: '-2px',
            },
            '&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection': {
              backgroundColor: 'rgba(224, 159, 62, 0.24)',
            },
          },
          { dark: true }
        );

        class VerifiedBarMarker extends GutterMarker {
          toDOM() {
            const span = document.createElement('span');
            span.className = 'cm-verified-bar';
            span.setAttribute('aria-hidden', 'true');
            return span;
          }
        }

        const verifiedBarInstance = new VerifiedBarMarker();
        setVerifiedLinesEffect = StateEffect.define();

        // Only populated post-solve (verified state); strictly empty while idle or failing.
        const verifiedLineField = StateField.define({
          create() {
            return [];
          },
          update(lines, tr) {
            for (const eff of tr.effects) {
              if (eff.is(setVerifiedLinesEffect)) {
                return eff.value;
              }
            }
            if (tr.docChanged && lines.length > 0) {
              return [];
            }
            return lines;
          },
        });

        const verifiedMarkerGutter = gutter({
          class: 'cm-marker-gutter',
          markers(editorView) {
            const lines = editorView.state.field(verifiedLineField);
            const builder = new RangeSetBuilder();
            if (!lines || lines.length === 0) {
              return builder.finish();
            }
            const uniqueSorted = [...new Set(lines)].sort((a, b) => a - b);
            for (const lineNum of uniqueSorted) {
              if (lineNum >= 1 && lineNum <= editorView.state.doc.lines) {
                const line = editorView.state.doc.line(lineNum);
                builder.add(line.from, line.from, verifiedBarInstance);
              }
            }
            return builder.finish();
          },
        });

        const hadFocus = fallbackTextarea && document.activeElement === fallbackTextarea;
        if (fallbackTextarea) {
          currentValue = fallbackTextarea.value;
        }

        container.innerHTML = '';
        fallbackTextarea = null;

        const runShortcut = keymap.of([
          {
            key: 'Mod-Enter',
            run: () => {
              onRunTests?.();
              return true;
            },
          },
          {
            key: 'Mod-b',
            run: () => {
              onBreakCode?.();
              return true;
            },
          },
          {
            key: 'Escape',
            run: (editorView) => {
              editorView.contentDOM.blur();
              return true;
            },
          },
        ]);

        const pasteSanitizer = EditorView.domEventHandlers({
          paste(event, editorView) {
            const pasted = event.clipboardData?.getData('text/plain');
            if (typeof pasted !== 'string') {
              return false;
            }
            const cleaned = cleanPastedCode(pasted, currentLang);
            if (cleaned === pasted) {
              return false;
            }
            event.preventDefault();
            const tr = editorView.state.replaceSelection(cleaned);
            editorView.dispatch(tr);
            return true;
          },
        });

        const state = EditorState.create({
          doc: currentValue,
          extensions: [
            runShortcut,
            pasteSanitizer,
            verifiedLineField,
            verifiedMarkerGutter,
            lineNumbers(),
            highlightActiveLine(),
            drawSelection({ cursorBlinkRate: 1000 }),
            history(),
            indentOnInput(),
            saboteurTheme,
            syntaxHighlighting(saboteurHighlight),
            keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
            langCompartment.of(langExtensions[currentLang] || langExtensions.python),
            EditorView.updateListener.of((update) => {
              if (update.docChanged) {
                currentValue = update.state.doc.toString();
                notifyChange();
              }
            }),
          ],
        });

        view = new EditorView({
          state,
          parent: container,
        });

        if (verifiedLines.length > 0 && setVerifiedLinesEffect) {
          view.dispatch({
            effects: setVerifiedLinesEffect.of(verifiedLines),
          });
        }

        if (hadFocus) {
          view.focus();
        }
      }
    )
    .catch((err) => {
      console.warn('CodeMirror CDN unavailable; using fallback editor:', err);
    });

  return {
    getValue() {
      if (view) {
        return view.state.doc.toString();
      }
      if (fallbackTextarea) {
        return fallbackTextarea.value;
      }
      return currentValue;
    },
    setValue(text, { resetCursor = false } = {}) {
      currentValue = String(text ?? '');
      verifiedLines = [];
      if (view) {
        const effects = setVerifiedLinesEffect ? [setVerifiedLinesEffect.of([])] : [];
        const spec = {
          changes: { from: 0, to: view.state.doc.length, insert: currentValue },
          effects,
        };
        if (resetCursor) {
          spec.selection = { anchor: 0 };
        }
        view.dispatch(spec);
        if (resetCursor && view.scrollDOM) {
          view.scrollDOM.scrollTop = 0;
        }
      } else if (fallbackTextarea) {
        fallbackTextarea.value = currentValue;
        if (resetCursor) {
          fallbackTextarea.setSelectionRange(0, 0);
          fallbackTextarea.scrollTop = 0;
        }
      }
      notifyChange();
    },
    setLanguage(lang) {
      currentLang = lang === 'cpp' || lang === 'javascript' ? lang : 'python';
      if (view && langCompartment && langExtensions[currentLang]) {
        view.dispatch({
          effects: langCompartment.reconfigure(langExtensions[currentLang]),
        });
      }
    },
    // Only call after round is verified clean; never mark lines before solved.
    setVerifiedLines(lines) {
      verifiedLines = Array.isArray(lines) ? [...lines] : [];
      if (view && setVerifiedLinesEffect) {
        view.dispatch({
          effects: setVerifiedLinesEffect.of(verifiedLines),
        });
      }
    },
    focus() {
      if (view) {
        view.focus();
      } else if (fallbackTextarea) {
        fallbackTextarea.focus();
      }
    },
  };
}
