# Project Guidelines

## Code Style

- Use descriptive `snake_case` names for new JavaScript functions, variables, and state fields.
- Prefer clear, atomic functions and avoid unnecessary abstraction.

## Choice Popups

- Use plain text and black rectangular outlines for choices, with a thicker black border for the selected choice.
- Capitalize choice labels and titles, and use a Submit button to confirm a selection.
- Dismiss cancellable popups by clicking outside the popup; do not add a Cancel button.
- Do not dismiss mandatory interactions that must be resolved to continue the game.

## Architecture

- Keep the fixed game-state schema in `game-state.js`.
- Keep phase transitions in `phase-transitions.js`.
- Keep phase setup and actions in the relevant module under `phases/`.
- New runtime files must not import from `old/`.

## Reuse Existing Code

Before creating a new function, helper, variable, constant, or state field:

1. Search the current runtime for existing definitions and usages.
2. Search `old/` for applicable prior implementations.
3. Reuse existing code when it satisfies the requirement.
4. Only add new code when no suitable implementation exists.
5. Do not duplicate or rename existing behavior unnecessarily.
6. Do not add compatibility fallback chains for obsolete, alternate, or guessed field names when the current schema is known. Use the canonical field directly and surface invalid data explicitly.
7. Do not use defensive coding or silent fallback values. If the data is invalid, let it fail loudly instead of masking the problem.

## Confirm Before Implementation

- Before modifying code, explain the proposed implementation plan and wait for the user to confirm it.
- Do not begin implementation until the user explicitly approves the plan.

## State and Phase Responsibilities

- Initialize the complete fixed state shape in `game-state.js`.
- Use `transition_to_phase()` to validate and change phases.
- Keep phase setup functions responsible only for initializing their phase-specific state.
- Do not reset existing state unless the game rules explicitly require it.
- Prefer explicit failures over silent fallbacks.
