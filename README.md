# Sidechat

A mini social media platform for **CodeAlpha Full Stack Development · Task 2**.

## Run on Windows or another supported system

Install **Node.js 24 or newer**, extract the ZIP, and open
`CodeAlpha_SocialMediaPlatform` in VS Code. Open its terminal and run these
commands one at a time:

```powershell
npm ci
npm start
```

Open **[http://127.0.0.1:3001/](http://127.0.0.1:3001/)**. The terminal also
prints the full URL. Leave it open while using the app and press Ctrl+C to stop
the server. Port 3001 allows Sidechat to run alongside the Task 1 store on port
3000. If needed, choose another port in PowerShell with `$env:PORT = "3002"`
before running `npm start`.

The first run creates `data/sidechat.sqlite` and adds three sample profiles with
posts. You can browse them as a guest. Create your own account to interact.
Node includes the SQLite driver, so a separate database install is unnecessary.

## Demo flow

1. Create an account with a test email such as `om.demo@example.com`.
2. Open **Profile → Edit profile**, enter a bio, and save.
3. Return to **Feed** and publish a post.
4. Open **Discover**, find Anika, and follow her. Open **Feed → Following** to
   see her posts and your own.
5. Like Anika’s post, open its conversation, and leave a comment. Toggle the
   like again to remove it.
6. Open Anika’s profile and unfollow her. Confirm that her posts leave the
   Following feed.
7. Sign out, then back in to confirm your profile and posts are saved.

## Implementation

| Requirement | Implementation |
| --- | --- |
| User profiles | Public profiles, editable display name and bio, post and follow counts |
| Posts and comments | Text posts, individual conversations, and paginated lists |
| Likes | Like/unlike with live count updates |
| Following | Follow/unfollow and a dedicated Following feed |
| Frontend | Responsive HTML, CSS, and JavaScript |
| Backend | Express.js JSON API and session authentication |
| Database | SQLite tables for users, sessions, posts, comments, likes, and follows |

Passwords are hashed with scrypt. Sessions use HTTP-only cookies, and writes
require authentication apart from account registration and sign-in. Database
constraints prevent duplicate likes and follows.

## Submission

Use `CodeAlpha_SocialMediaPlatform` as the GitHub repository name for Task 2.
For the LinkedIn demo, record the profile, follow, post, like, and comment flow,
then include the repository link in your post. Submit through the CodeAlpha
form shared in the internship WhatsApp group.
