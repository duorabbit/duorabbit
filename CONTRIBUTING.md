# Contributing

Where to ask, report a bug or a vulnerability and propose something: [Help](README.md#help) in the
README.

## Before your first pull request

- duoRabbit has two licences: MIT for `packages/tracker` and AGPL-3.0 for everything else. Your change
  comes under the licence of the part that it touches.
- You sign a [Contributor License Agreement](https://cla-assistant.io/duorabbit/duorabbit) (CLA) once. CLA
  Assistant asks for it in your first pull request, and without it the change cannot be merged.
- Under the CLA you keep the copyright to your work and give duoRabbit the right to license it under any
  other terms too, commercial ones included. Your work also stays under the licence that it came in
  under. This lets duoRabbit change its licence later without asking every contributor.
- If a part of your change is not your own work, say in the pull request whose it is, where it comes from
  and under which licence.

## Make a change

1. Open an issue first if the change is more than a small fix, so that we agree on it before you write
   the code.
2. Set the project up as the [README](README.md#develop) says. [AGENTS.md](AGENTS.md) has the rules for
   code, tests, logs and commits. They are the same for people and for AI agents.
3. Run `make fmt`, then `make check`. If the change can be seen in a browser or in an answer of the
   server, run `make e2e` too. CI repeats the checks, and the end-to-end tests on the container.
4. Open a pull request from your fork to `main` and say what changes and why.
