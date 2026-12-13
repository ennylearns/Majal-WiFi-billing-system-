const EXEMPT_LINE =
  /^\s*(?:\/\s*<reference\b|@ts-(?:expect-error|ignore|nocheck|check)\b|eslint-(?:disable|enable)(?:-next-line|-line)?\b|prettier-ignore\b|(?:istanbul|v8|c8)\s+ignore\b)/;

const EXEMPT_BLOCK =
  /^\s*(?:@ts-(?:expect-error|ignore|nocheck|check)\b|eslint-(?:disable|enable)\b|prettier-ignore\b|(?:istanbul|v8|c8)\s+ignore\b)/;

module.exports = {
  meta: {
    type: "problem",
    docs: {
      description:
        "Disallow prose comments; allow only compiler, linter, and formatter directives",
    },
    schema: [],
    messages: {
      proseComment:
        "Prose comments are disallowed. Make code self-documenting or record domain/API context in docs/ or GLOSSARY-MAP.md.",
    },
  },
  create(context) {
    const sourceCode = context.sourceCode ?? context.getSourceCode();
    return {
      Program() {
        for (const comment of sourceCode.getAllComments()) {
          const pattern = comment.type === "Line" ? EXEMPT_LINE : EXEMPT_BLOCK;
          if (!pattern.test(comment.value)) {
            context.report({
              loc: comment.loc,
              messageId: "proseComment",
            });
          }
        }
      },
    };
  },
};
