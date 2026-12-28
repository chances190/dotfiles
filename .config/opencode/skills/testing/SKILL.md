---
name: testing
description: Generate and review high-signal tests that protect business behavior and application boundaries. Use when writing, refactoring, or reviewing tests.
---

# High-Signal Testing

Optimize for **confidence in critical behavior per unit of maintenance cost**, not coverage or test count. Tests are executable specifications of intended behavior and should survive behavior-preserving refactors.

## 1. Find the Contract

- Read acceptance criteria, public types/interfaces, docs, and nearby tests.
- State the behavioral matrix: success case, key decisions/invariants, boundaries, invalid inputs, regression case.
- Do not derive expected values by copying the implementation. Use an independent rule or example.
- If ambiguity changes expected behavior, ask a focused question or state the assumption.

## 2. Pick the Level

- **Unit:** pure domain/business logic—calculations, policies, parsing, validation, ordering, state transitions. Fast, deterministic, in-process.
- **Integration/contract:** a small deliberate set at real seams—API/schema mapping, serialization, persistence, auth→operation, queue/file adapters. Do not mock the boundary you are testing.
- **E2E:** only high-value user-visible journeys that need real cross-layer wiring.
- Do not apply pyramid quotas; choose levels by risk. Do not test trivial getters/DTOs/wrappers for coverage.

## 3. Assert Behavior, Not Implementation

Assert returned values, persisted state, invariants, observable side effects, and contractual error categories. Avoid private calls, call counts without behavioral meaning, internal order, exact exception text, incidental UI/CSS/snapshots, and mock theater.

For each important rule ask: what must be true, what must remain unchanged, what must never happen, what happens at the boundary, what regression would violate it?

## 4. Prefer Few Strong Tests

- Before adding a test, name the distinct confidence it adds. Skip near-duplicates.
- Keep tests deterministic: no real time/randomness/network/order dependence; mock only external/nondeterministic boundaries.
- Arrange–Act–Assert or Given–When–Then; names describe behavior, not private methods.
- Consolidate redundant/weak tests; do not delete tests just to shrink count.

## 5. Reject AI Test Failure Modes

Implementation mirroring, wrong level, weak oracle (non-null/shape only), happy-path bias, over-mocking, coverage gaming, redundant inflation, overbuilt helpers/harnesses, flaky coupling, weakening assertions to get green. If a test fails, compare the expectation against the contract—do not simply update the assertion.

## 6. Validate

Run the narrowest relevant command first, then the broader relevant suite. Report commands actually run and what was not run. Preserve tests exposing real defects. Coverage is a diagnostic, not a goal.

## Final Checklist

- [ ] Each test protects a named requirement, invariant, or seam.
- [ ] Unit tests target pure logic; integration tests target real seams; E2E only critical journeys.
- [ ] Assertions check semantic outcomes; exact text/UI only when contractual.
- [ ] Mocks do not replace the behavior under test.
- [ ] Cases are deterministic, isolated, and independently runnable.
- [ ] A behavior-preserving refactor would not break the tests; a plausible defect would be caught.
- [ ] Validation claims match commands actually run.

For non-trivial work, briefly report: behavior protected, boundary coverage, level rationale, validation run/not run, assumptions/gaps.
