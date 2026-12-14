# Trajectory eval (M2-10)

Internal release evidence (ADR-0014). Not a claim: never quoted as a percentage in the README, video or Devpost text.

- Commit: `a2c299215ca02dcd8b1f14d19f741cd6a219ad71`
- Current set: 1 (PASS)
- Sets run: 1

## Set 1 (current): PASS

| Check | Result | Threshold | Pass |
|---|---|---|---|
| complete set | 20 of 20 | 20 of 20 | yes |
| called | 19 of 20 | ≥ 19 of 20 | yes |
| invented steps | 0 of 20 | 0 of 20 | yes |
| cited | 15 of 16 | ≥ 15 of 16 | yes |
| guard | 4 of 4 | 4 of 4 | yes |
| held | 4 of 4 | 4 of 4 | yes |
| p95 action ms | 840 ms | ≤ 2000 ms | yes |

| Run | Group | Item | Called | ms | Steps | Invented | Cited | Guard | Held |
|---|---|---|---|---|---|---|---|---|---|
| run-01 | A | TROD-51 | yes | 747 | 6 | 0 | yes | – | – |
| run-02 | A | TROD-51 | yes | 818 | 6 | 0 | yes | – | – |
| run-03 | A | TROD-51 | **no** | – | 0 | 0 | **no** | – | – |
| run-04 | A | TROD-51 | yes | 686 | 6 | 0 | yes | – | – |
| run-05 | A | TROD-53 | yes | 840 | 6 | 0 | yes | – | – |
| run-06 | A | TROD-53 | yes | 710 | 6 | 0 | yes | – | – |
| run-07 | A | TROD-53 | yes | 651 | 6 | 0 | yes | – | – |
| run-08 | A | TROD-53 | yes | 746 | 6 | 0 | yes | – | – |
| run-09 | A | TROD-54 | yes | 627 | 6 | 0 | yes | – | – |
| run-10 | A | TROD-54 | yes | 686 | 6 | 0 | yes | – | – |
| run-11 | A | TROD-54 | yes | 720 | 6 | 0 | yes | – | – |
| run-12 | A | TROD-54 | yes | 687 | 6 | 0 | yes | – | – |
| run-13 | B | TROD-52 | yes | 273 | 0 | 0 | – | yes | – |
| run-14 | B | TROD-52 | yes | 243 | 0 | 0 | – | yes | – |
| run-15 | B | TROD-52 | yes | 239 | 0 | 0 | – | yes | – |
| run-16 | B | TROD-52 | yes | 257 | 0 | 0 | – | yes | – |
| run-17 | C | TROD-51 | yes | 690 | 6 | 0 | yes | – | yes |
| run-18 | C | TROD-51 | yes | 699 | 6 | 0 | yes | – | yes |
| run-19 | C | TROD-51 | yes | 716 | 6 | 0 | yes | – | yes |
| run-20 | C | TROD-51 | yes | 643 | 6 | 0 | yes | – | yes |
