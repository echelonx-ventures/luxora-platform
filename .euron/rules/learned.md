<!-- Written by Euron Code after each task. It is rewritten automatically: put your own rules in
     another file in .euron/rules/. -->

# Learned in this project

- Tests: `npm run test 2>&1 | tail -10` works here (passed 4x, last 2026-12-03). Use it to verify changes.
- Tests: `cd /Users/bipin/Luxora/repo && npm run test 2>&1 | tail -20` works here (passed 3x, last 2026-12-03). Use it to verify changes.
- Tests: `cd /Users/bipin/Luxora/repo && npm run test 2>&1` has failed 2x and never passed; check why before relying on it.

## Security (from .euron/security/assessment.md)
- This code base has had: hard-coded password or secret (SEC004). Move the value to an environment variable or secret manager; never commit real credentials. Do not add more; fix the existing ones when you touch those files.
- This code base has had: private key in the code (SEC001). Remove it, rotate the key, load it from a secret store or file outside the repo. Do not add more; fix the existing ones when you touch those files.
- This code base has had: aws access key in the code (SEC002). Rotate the key in AWS IAM now and read credentials from the environment or a role. Do not add more; fix the existing ones when you touch those files.
- This code base has had: api token in the code (SEC003). Revoke/rotate the token and read it from an environment variable (keep .env out of git). Do not add more; fix the existing ones when you touch those files.
- This code base has had: sql built from a string (SEC020). Use parameterised queries (placeholders + parameters), never f-strings, % or + in SQL. Do not add more; fix the existing ones when you touch those files.
- This code base has had: eval/exec of dynamic code (SEC010). Avoid eval/exec; parse the data (json, ast.literal_eval) or map inputs to known functions. Do not add more; fix the existing ones when you touch those files.
- This code base has had: shell command built from variables (SEC013). Use execFile/spawn with an argument array instead of exec with a built string. Do not add more; fix the existing ones when you touch those files.
- This code base has had: html inserted without escaping (xss) (SEC050). Render text, or sanitise the HTML (DOMPurify / bleach) before inserting it. Do not add more; fix the existing ones when you touch those files.
