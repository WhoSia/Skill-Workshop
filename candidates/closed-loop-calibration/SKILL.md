---
name: closed-loop-calibration
description: Calibrate a parameter, threshold or heuristic only from a derived rationale and a cumulative multi-round ledger, with reviewed outcomes fed back into the router or consensus and a counterexample gate that can reject a round. Never choose numbers by feel.
---

# CLOSED-LOOP-CALIBRATION — candidate calibration-loop skill

Change a number only for a stated reason, remember every review, and let the next decision use it. Calibration narrows uncertainty about a parameter; it is not evidence that the underlying method is accurate.

## Derive before tuning

- Every parameter arrives with a derivation from theory or from measured data: the formula, its units, its assumptions, and the value it implies. A logistic Elo-to-logit scaling, for instance, fixes a temperature constant as a multiple of the rating scale (`T = 16τ` for the usual base-10 conversion) rather than an arbitrary number; a threshold derived from an error model comes out as a formula, not a preference.
- If only a guess exists, label it a guess and keep it uncalibrated; state the measurement that would replace it.
- Show sensitivity: how far the parameter moves when each input moves. If that movement is larger than the effect being measured, this data does not identify the parameter yet.

## Keep a cumulative ledger

- Append every review outcome to a durable ledger, keyed by the units of the model (engine × language, model × document type) and carrying the round, the error class and the source. The ledger is the error memory: read it before routing, never rewrite past entries, and append corrections as new records.
- A few records are an indicator, not a weight. Leave the feedback off by default and switch it on only where the ledger is large enough for the unit in question; a default-off loop must leave existing behaviour byte-identical.

## Close the loop

- Feed review into the decision point it should change: reviewed corrections update the reliability weights and escalation thresholds of the router or consensus for the next round, and that round's outcomes are appended in turn.
- Record each round's state (weights, thresholds, ledger size) so it can be replayed. Identical inputs and state must produce identical decisions.
- Cap what one round can move and keep the previous state restorable; a regression in reviewed accuracy reverts to it.

## Counterexample gate

- A round passes only when it survives the registered counterexamples: known failure cases must still be caught, or be explicitly demoted with a reason. Add each newly observed failure as a counterexample before the next calibration.
- Report the derived value, the ledger evidence and its size, the sensitivity, the counterexamples checked, and what stays uncalibrated. Do not present a calibrated parameter as a validated model.

## Result

Return the derivation with units, the ledger entries used and their count, the state change per round, the counterexample results, and the rollback state.
