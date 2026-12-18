# Working on Kinlo with GitHub

Use a **private repository** while the project is under development. GitHub stores the source; it does not host the running CRM or its PostgreSQL data.

## First push

1. Review `git status --short` and `git diff`. Stage only the files you intend to share. Run `git diff --cached --stat` and `git diff --cached --check` before committing. Do not force-add ignored files.
2. Commit the reviewed changes. On GitHub, create an empty repository without a starter README, license, or `.gitignore`; this checkout already has history.
3. From the project root, connect and push. Replace `OWNER` and `REPO` with the new repository's names:

   ```sh
   git remote add origin https://github.com/OWNER/REPO.git
   git push -u origin main
   ```

   Check `git remote -v` first. If `origin` already exists, verify its destination rather than adding another entry. Authenticate through Git's credential manager or SSH, not with a token in the remote URL.

Never commit `.env.local`, `.secrets/`, `.data/`, PostgreSQL dumps, backups, test recordings, or real customer data. Keep the example environment files when they contain placeholders only. Dependencies, web and desktop builds, and Playwright artifacts are generated locally and ignored.

## Day-to-day work

Create a short-lived branch, commit your changes, push the branch, and open a pull request into `main`. The **CRM checks** workflow runs database-backed tests, Chromium tests, and a build using a fresh PostgreSQL service with restricted application roles. It does not use deployment secrets or deploy anywhere. After the first successful run, make the `verify` check required on `main` if your GitHub plan supports it.

For real users, follow [the production deployment checklist](production-deployment.md) separately. Do not upload real data to GitHub or use the localhost email preview for live delivery.
