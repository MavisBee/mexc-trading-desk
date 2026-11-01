# Ask the desk and preserving data during updates

Ask the desk uses the existing local DEEPSEEK_API_KEY. Open the Ask the desk tab after restarting the updated dashboard. Questions and a limited paper snapshot go to DeepSeek; real account balances, environment files and keys are not automatically included. Never paste credentials. Answers are commentary, not trading instructions. No tools or action permissions are given to the model. Each question is independent, with the last 30 answers saved in data/bot.sqlite. Internet and API credit are required. Failed provider requests still count toward the 20-per-Lagos-day request limit; requests must be ten seconds apart. The trading workers do not wait for chat.

## Update an existing phone installation

Updates do not automatically reach your phone when code is changed on Windows. Publish the checked source to the private repository, then update the existing phone folder. Do not clone over it, remove data/, overwrite .env, or use git clean -fdx.

1. Stop demo in the dashboard and wait for the scanner to exit. Stop the phone supervisor too, so it cannot restart during maintenance. Wait until no dashboard or fleet process remains. Do not interrupt a database write or copy a running SQLite database as a single file.
2. In Termux, back up the stopped installation into private home storage:

```bash
cd ~
umask 077
backup_name="mexc-desk-backup-$(date +%Y%m%d-%H%M%S).tar.gz"
tar --exclude=mexc-trading-desk/node_modules --exclude=mexc-trading-desk/.git -czf "$backup_name" mexc-trading-desk
tar -tzf "$backup_name" >/dev/null
```

Stop if either command fails. This backup contains secrets: keep it private, never upload it to GitHub or chat. A backup on the same phone does not protect against losing that phone. Keep a protected copy elsewhere.

3. Update the existing checkout, stopping at any failed command:

```bash
cd ~/mexc-trading-desk
git status --short
git pull --ff-only
npm ci
npm run check
npm run build
```

If tracked files have local edits, resolve them before pulling; do not force-reset. The repository ignores .env, data/, and logs/, so a normal pull does not replace them. This release does not change the database schema. Future schema changes require a backup and reviewed migration; no update can guarantee zero loss.

4. Restart the configured supervisor (or dashboard for a manual installation), sign in and verify settings, paper equity, positions and activity history before pressing Start demo. Only one host should manage the portfolio. Maintenance creates a monitoring gap; local simulated stops cannot operate while stopped.

For rollback, stop all processes and restore the complete matching code and data backup into a separate folder. Verify it before changing the startup path. Do not roll an old database over newer trades without reconciling the missing history. Initial Windows-to-phone migration is separate: cloning GitHub transfers code only, not your private data or keys.
