# UI test on a clean WordPress (Playground)

Clean stack: WordPress 7.2, Kadence theme (from WordPress.org), official LearnDash 5.1.4, this plugin.

1. Put an unmodified LearnDash build in `plugins/sfwd-lms` and this plugin (from `git archive`) in `plugins/course-steps-navigator`.
2. Start (Git Bash needs `MSYS_NO_PATHCONV=1`):

       npx @wp-playground/cli@latest server --wp=7.2 --php=8.3 --login --port=9400 --blueprint=./blueprint.json \
         --mount-dir ./plugins/sfwd-lms /wordpress/wp-content/plugins/sfwd-lms \
         --mount-dir ./plugins/course-steps-navigator /wordpress/wp-content/plugins/course-steps-navigator \
         --mount-dir . /wordpress/csnav-tests

   Run it once with `--php=8.3` and once with `--php=7.4`.

3. `npm i playwright`, then `BASE=http://127.0.0.1:9400 node test.js` (run `npx playwright install chromium` first, or point `CHROME_PATH` at a local Chrome/Chromium).
   `node test-saving-access.js` (same variables, also on a fresh server) checks saving edge cases, steps of other authors and quiz nesting. Its data comes from `fixture-access.php`.
4. `node shots.js` retakes the WordPress.org screenshots into `shots/`; copy them to `.wordpress-org/`.
5. Empty-step detection: open `/csnav-tests/detect.php` (with the auto-login cookie, e.g. `curl -L -c jar -b jar`). It prints a JSON table case / expected / actual and `passed` / `total`.

The blueprint creates a test course (IDs 4-9 on a fresh site). On a fresh install LearnDash shows a telemetry opt-in and then redirects to the post list; `test.js` handles that.
