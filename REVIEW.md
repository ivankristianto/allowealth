# Code review

Review the PR diff at its head SHA. Report project failures as Important every time. Cite the file and line for each finding, explain the trigger and effect, and suggest a correction. Style and naming are a Nit. Report five of those at most.

Recheck auth and workspace boundaries, money and currency calculations, and database migrations when the diff touches them. Follow the changed path through its callers and check the negative case. For hooks and check scripts, recheck exit codes, failure output, and isolation in a fresh clone.

Skip lockfiles, generated files, and checks CI already runs. Record the reviewed SHA, findings, and verdict.
