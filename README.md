# Prompt Syntax Validator

A simple browser project that checks the structure of an AI prompt using ideas from Theory of Computation.

## Files

- `index.html` — the validator page
- `style.css` — page styling
- `app.js` — tokenization, parsing, and validation logic

## How to run

1. Keep all three files in the same folder.
2. Open `index.html` in a web browser.
3. Click **Load example** or enter a prompt.
4. Click **Validate prompt** to see the result.

No installation is required.

## Prompt format

```text
PROMPT {
  ROLE: "You are a patient tutor"
  TASK: "Explain photosynthesis simply"
  INPUT: "The learner is 12 years old"
  OUTPUT: "A short explanation with one question"
  CONSTRAINTS: ["Use simple language", "Stay under 150 words"]
}