# AGENTS.md — spacex-mission-dashboard

## Attribution Git (tous les profils Hermes)

- **Auteur/committer** : identité globale `mathieulehan <mathieu.lehan@gmail.com>` (email vérifié GitHub + clé SSH de signing enregistrée sur le compte → badge **Verified**). Ne surcharge jamais `user.name` / `user.email` dans un commit, et n'utilise pas `--no-gpg-sign`.
- **Hermes Agent en co-auteur** : termine chaque message de commit (et chaque message de squash merge) par :

  ```
  Co-authored-by: Hermes Agent <366233054+hermes-agent-mathieu@users.noreply.github.com>
  ```

  L'email noreply lie le compte GitHub bot `hermes-agent-mathieu` : Hermes Agent apparaît alors sur le commit et dans les Contributors, comme Copilot.
- **Merge** : uniquement via GitHub (`gh pr merge --squash --delete-branch`, profil `pr`). Jamais de merge local `git merge` + `push` — le commit de merge local ressort **Unverified** sur GitHub.
- Après merge, vérifier `commit.verification.verified == true` via l'API GitHub.
