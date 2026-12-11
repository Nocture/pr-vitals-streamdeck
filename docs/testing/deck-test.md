# Test on a Stream Deck

The unit tests do not show what a real deck does. This test checks the packaged plugin on your Stream Deck XL, from
the update to the log. It follows a user with a GitHub account only, a user with a Bitbucket account only, and a user
with both.

Mark each step pass, fail or not tested. When a step fails, write down what the key showed. A photo of the key helps.

How to read this test:

- Step 3.5 means section 3, step 5.
- Text in double quotes is text on a key. A slash marks a new line on the key: "Token / expired" is "Token" on one
  line and "expired" on the next.
- Text in `code` is text on the settings page, in the log or in a terminal.
- The [README](../../README.md) and [Troubleshooting](../troubleshooting.md) explain each face, with images.
  [How it works](../how-it-works.md) has every rule. This test points to them and does not repeat them.
- Some presses open a page of the docs on GitHub. Until the docs of this version are on the main branch of the
  public repository, GitHub can show a 404 page there. Then check only the address.

## 0. Before you start

You need:

- Stream Deck 7.1 or later on Windows, with a Stream Deck XL connected. The key counts in this test are for the XL.
- WSL with this repository. The commands of this test run there, in the repository folder.
- For the update in section 1: GitHub PR Vitals in use on the deck. Its settings have your GitHub token. One page of
  your own profile is full of **PR slot** keys, with **My PRs** and **Deploy** on the last two keys of its bottom
  row. This test calls it the test page. For a first install, install the packaged file as in step 1.1, paste your
  GitHub token on the **Account** tab, and make the test page. Then go on with step 1.3, and mark steps 1.4 and 1.5
  not tested.
- A GitHub account and a Bitbucket Cloud account, each with open pull requests. Some steps also need a colleague who
  can ask for your review.
- A copy of your GitHub token and of your Bitbucket token, for example in your password manager. The **Token** fields
  hide the tokens, so you cannot copy them back out. Sections 3, 4 and 8 remove a token and then put it back from
  your copy. Without a copy, you need a new token. [Tokens](../tokens.md) has the steps.
- The Stream Deck window open on your screen. Stream Deck asks its questions in that window: at the install, and at
  the first press of each summary key.
- About two hours, plus 10 minutes on one list in step 5.7 and a sleep of 20 minutes for section 11.

1. Back up your profiles. Copy the folder `ProfilesV3` from `%APPDATA%\Elgato\StreamDeck\` to a safe place.
   Expect: a copy of the folder. [After the test](#after-the-test) says when you need it.
2. Make the packaged file. In WSL, in the repository folder:

   ```bash
   make package
   ls dist
   ```

   Expect: the checks pass, and `ls dist` shows `com.nocture.prvitals.streamDeckPlugin`.
3. Have a Jira API token with scopes at hand. If you have none, follow steps 1 to 7 of
   [The Jira token](../tokens.md#the-jira-token). Keep the token for section 2.
   Expect: you can paste the token.
4. Find the log. The plugin writes its log in the `logs` folder of the plugin folder:
   `%APPDATA%\Elgato\StreamDeck\Plugins\com.nocture.prvitals.sdPlugin\logs\`. The newest log is
   `com.nocture.prvitals.0.log`. Each start of the plugin begins a new log. To read the log in WSL, set `LOGS` once
   in each terminal:

   ```bash
   APPDATA_FOLDER="$(wslpath "$(cmd.exe /c 'echo %APPDATA%' 2>/dev/null | tr -d '\r')")"
   LOGS="$APPDATA_FOLDER/Elgato/StreamDeck/Plugins/com.nocture.prvitals.sdPlugin/logs"
   tail -n 20 "$LOGS/com.nocture.prvitals.0.log"
   ```

   Expect: the last lines of the log. Each line starts with a time in UTC.

## 1. Install over the old plugin

This section updates GitHub PR Vitals. PR Vitals keeps the plugin id of GitHub PR Vitals, so Stream Deck replaces
the old plugin and keeps its keys and settings. PR Vitals for Bitbucket is a separate plugin. If it is installed,
leave it as it is until [After the test](#after-the-test).

1. In WSL, run `explorer.exe "$(wslpath -w dist)"` in the repository folder. Windows opens the folder. Double-click
   `com.nocture.prvitals.streamDeckPlugin`. If Windows does not open the file from there, copy it to Windows first:
   `cp dist/com.nocture.prvitals.streamDeckPlugin /mnt/c/Users/<you>/Downloads/`.
   Expect: Stream Deck asks to install PR Vitals. It can say that it replaces the plugin that is installed.
2. Accept.
   Expect: Stream Deck installs the plugin. It does not ask about profiles yet. The keys of the test page fill again
   within a few seconds. They can show "No PR" first. Then each PR slot key shows what it showed before the update.
   **My PRs** and **Deploy** show their counts, with the GitHub mark at the right end of their band, as before. No
   PR key has a host chip, "GH" or "BB", at the right end of its bottom line. If the first key shows
   "Add a / token", the install lost the settings. Write it down. Click a plugin key, open the **Account** tab,
   paste your GitHub token in the **Token** under **GitHub**, and wait a second.
3. In the Stream Deck window, open the action list on the right. Open the **PR Vitals** category.
   Expect: seven actions, each with its own icon: **PR slot**, **Deploy slot**, **Review slot**, **My PRs**,
   **Deploy**, **Review** and **Back**.
4. Open the profile list at the top of the Stream Deck window.
   Expect: the list profiles of GitHub PR Vitals that you installed are still there: **PR Vitals**, **PR Deploy** and
   **PR Review**. Stream Deck never removes an installed profile. Leave them until [After the test](#after-the-test).
5. Click **My PRs** in the Stream Deck window. Look at **Style**. Then press the **All keys** tab.
   Expect: the style that you used before the update has a blue frame. **Show PRs from** has the same ticks as
   before. **Repo colours** has the same colours as before.

## 2. One account, GitHub only

Only the GitHub token is set now. This is the path of a user with a GitHub account only. The plugin must look and
work as before the update: no **Account** setting, no host chip, and no host name on a key.

### Settings

Click **My PRs** in the Stream Deck window. Its settings open below the keys. Every key opens the same settings page.
It has three tabs, **This key**, **All keys** and **Account**, and the account status in its footer. **This key**
shows the parts of the key that you clicked.

1. Press the **This key** tab. Look at the top of the page.
   Expect: a card with the My PRs face in your style, and the text "Counts your open pull requests". Below that,
   **Style** with three pictures: Scoreboard, Signal and Ledger. The page has no **Account** part.
2. Look at the footer.
   Expect: a green dot and a line such as `<your login> · updated 14:03 · every 60 s`. The line does not name
   GitHub. The time is from the last minutes, and it moves on each minute. **Build** is below it.
3. Press the **Account** tab.
   Expect: three parts: **GitHub**, **Bitbucket** and **Jira**. Below the GitHub **Token**:
   `✓ <your login> · <your email>`. If the token has no `user:email` scope, the line shows the login only. The
   Bitbucket **Token** is empty. Below it are three steps to make a Bitbucket token, with **Open the token page** and
   **Step by step**.
4. Press the **All keys** tab. Look at **Show PRs from**.
   Expect: no heading above the chips. The first chip is `<your login> (your own repos)`, not ticked. The
   organisation of your PRs is a chip, ticked. Untick the organisation of your PRs.
   Within a few seconds, every PR slot key shows "No PR", unless you have PRs in other organisations. Without such
   PRs, **My PRs** shows "0" and "no PRs", with "0" in its band.
5. Tick the organisation again.
   Expect: within a few seconds, the keys show your PRs again.
6. Press the **Account** tab. Look at **Site** under **Jira**.
   Expect: your Jira site with `· found` and the button **Change**. When no organisation name matches your site,
   **Site** is a text field that says `The plugin found no Jira site. Type yours.` Then type your site, such as
   `example.atlassian.net`, and wait two seconds. If you typed a site before the update, the field shows it, with
   `Clear the field to let the plugin find the site.`
7. If the Jira **Token** has a value, delete it. Wait a second.
   Expect: the line below the field says
   `Tickets open in Jira without it. With it, a key shows a tick when its ticket is done.`, with the link
   **How to make a Jira token**. Within a few seconds, no key shows a tick.
8. Paste the Jira token of step 0.3 in the Jira **Token**. Wait a second, because the field saves after a short
   delay.
   Expect: `Checking...`, then `✓ Done tick on · <N> projects`. Within a few seconds, each PR with a resolved ticket
   shows a white tick. If Jira takes none of your GitHub emails, the line says
   `Jira refused the token. Check the token and its scope read:jira-work, or the email below.`, and an **Email**
   field shows. Without the `user:email` scope, it says `Jira needs the email of your Atlassian account. Type it below.`
   Type the email of your Atlassian account in **Email** and wait two seconds. Then expect the `✓` line.
9. Press **Change** next to **Site**. Type `no-such-site-pr-vitals.atlassian.net`. Wait two seconds.
   Expect: `This is not a Jira site. Check the address.` Within a few seconds, no key shows a tick.
10. Clear the **Site** field. Wait two seconds.
    Expect: the site of step 2.6 comes back, or the field of step 2.6 if the plugin did not find it then. Type your
    site again in that case. The ticks come back.
11. Press the **All keys** tab. Under **Repo colours**, click one repo. Note its hex value in the colour picker,
    such as `#3fb950`. Pick a new colour.
    Expect: one chip for each repo, with its name in its colour. The chip and the repo name on the keys of that repo
    take the new colour. To get the old colour back, enter the hex value that you noted.
12. Look at **Build** at the bottom. In WSL, run `git log -1 --format=%h` and
    `rg "plugin build" "$LOGS/com.nocture.prvitals.0.log"`.
    Expect: **Build** shows `<commit> · <date> <time> UTC`. The commit is the one that `git log` prints. The time is
    the time of `make package`, in UTC. The log line `PR Vitals plugin build` shows the same text. `-dirty` after the
    commit means that WSL had changes that were not committed.
13. Click a **PR slot** key in the Stream Deck window.
    Expect: the **This key** tab, with a card with a PR key and the text "Press", and a blue Jira key with "Press
    again within 3 s". No **Account** part. The same footer as on My PRs.
14. Click **Deploy** in the Stream Deck window.
    Expect: a card with the Deploy face in your style, and the text "Counts your approved pull requests".

### The list profile

If **PR Vitals - My PRs** is already in the profile list, from an earlier test, Stream Deck does not ask to install
it. The press of step 2.15 then switches the deck at once. Mark steps 2.15 and 2.16 not tested, and go on with step
2.17.

15. Press **My PRs** on the deck.
    Expect: in the Stream Deck window, Stream Deck asks to install the profile **PR Vitals - My PRs**. It asks because
    this is the first press, and the plugin does not install its profiles by itself.
16. Accept.
    Expect: the deck switches to **PR Vitals - My PRs**. If it does not switch, press **My PRs** again, and write it
    down.
17. Look at the top left key.
    Expect: a chevron, and "Back / my PRs".
18. Look at the other 31 keys. Compare their order with
    [The order of the keys](../how-it-works.md#the-order-of-the-keys).
    Expect: the newest created PR is on the key to the right of Back. The order goes left to right, then to the next
    row.
19. Look at the last key, at the bottom right. Press it. This step needs more than 31 open PRs. With fewer, mark it
    not tested.
    Expect: "+N / more PRs / on GitHub". 30 keys show a PR, and the last key counts the others. With 40 open PRs, it
    says "+10". The press opens your open PRs on GitHub, newest first. Apart from PRs in your own repos, the first 30
    PRs of that list are the PRs on the keys, in the same order.
20. Look at the faces. Compare them with [Reading a PR key](../../README.md#reading-a-pr-key) and
    [All the faces](../../README.md#all-the-faces).
    Expect:
    - A PR with a ticket of one of your Jira projects shows the ticket in the band. A PR without a ticket shows its
      number, such as "#4521".
    - The repo name sits on a dark chip, in the colour of the repo. No key has a host chip, "GH" or "BB", at the
      right end of its bottom line.
    - Only a PR that is ready to deploy has a coloured background: green, with a dark green band. Every other PR
      that is not a draft has a dark background.
    - A PR without checks has a light grey band with dark ticket text.
    - A draft has no band. A dot in the pipeline colour comes before its ticket, on a near-black background, with
      dim text. A draft without checks has a grey ring in place of the dot.
    - The text is sharp. No title touches a side of the key.
21. Find a PR that is not a draft and has running checks, and one that is not a draft and has failed checks. If there
    is none, mark this step not tested. A draft shows its pipeline only as the dot before its ticket.
    Expect: the band of the running PR fills amber from the left, and its stripes move. The band of the failed PR
    pulses red for 5 minutes after the plugin first sees it fail. Then it stays still.
22. Find a PR with conflicts, and one that is approved but behind its base branch. If there is none, mark this step
    not tested.
    Expect: on the PR with conflicts, the word "conflicts" flashes in magenta. On the other PR, "behind main" (or the
    name of its base branch) flashes in lavender. Each word changes about once a second between a chip and plain
    text. The flash does not stop.
23. Press a key with a ticket once.
    Expect: the PR opens in the browser. The key turns Jira blue. It shows "Press again / to open JIRA" and counts
    down: "3s", "2s", "1s".
24. Press the same key again before the countdown ends.
    Expect: the second press opens `<your Jira site>/browse/<ticket>`. It opens no second PR tab. The key shows its
    PR again.
25. Press a key with a ticket once. Wait for the end of the countdown. Then press the key again.
    Expect: after 3 seconds, the key shows its PR again. The next press opens the PR again, not the ticket, and the
    countdown starts again.
26. Press a key without a ticket. Then press it again before the countdown ends.
    Expect: the first press opens the PR. The key turns grey and shows "No JIRA / ticket" and the countdown. The
    second press opens nothing.
27. Find a key with a resolved ticket, such as a ticket in "Done". A ticket is resolved when its Jira status is in
    the Done category.
    Expect: a white tick at the right end of the band. The tick has the colour of the ticket text. On a draft, both
    are light grey.
28. Drag one PR slot key to another position on the deck.
    Expect: within a second, the PRs follow the new key order. Drag the key back.
29. Press **Back**.
    Expect: the deck returns to your own profile.

### Summary keys, in each style

You are on your own profile. Open [the summary image](../images/summary-states.svg) in a browser. In WSL:
`explorer.exe "$(wslpath -w docs/images/summary-states.svg)"`. Each row of the image is a style. Each column is a
state, with its counts under the name. Use the column that is closest to your PRs now.
[Summary keys](../how-it-works.md#summary-keys) says what each count means.

30. In the settings of **My PRs**, click **Scoreboard**. In the settings of **Deploy**, click **Signal**.
    Expect: **My PRs** looks like the Scoreboard row of the image. It shows four tiles: the total, failing, conflicts
    and running. A tile with 0 is dark. The total is always lit. **Deploy** looks like the Signal row. With no
    approved PR, it looks like the **Nothing approved** column: a near-black key with "0" and "approved" and no chip.
    Its band shows "Deploy" and no number. In every style, the band of both keys ends with the GitHub mark.
31. In the settings of **My PRs**, click **Signal**. In the settings of **Deploy**, click **Scoreboard**.
    Expect: both keys change at once, and so does the face in the card at the top of each page. **My PRs** looks like
    the Signal row. Its band shows "My PRs" and the total. The key takes the colour of the first problem: red for
    failing, magenta for conflicts, amber for running. The big number counts that problem, and chips at the bottom
    count the other problems. Without a problem, the key is grey and says "all green". **Deploy** looks like the
    Scoreboard row. It shows four tiles: ready, conflicts, behind and running. A tile with 0 is dark. With no
    approved PR, every tile shows "0".
32. Click **Ledger** in the settings of both keys.
    Expect: both keys look like the Ledger row. The band is grey. **My PRs** lists one problem per row, such as
    "2 failing". Without a problem, it lists passed, no checks and drafts, such as "5 drafts". With no approved PR,
    **Deploy** shows one row: "0 approved".
33. Find a PR that is not a draft and whose checks failed. If there is none, mark this step not tested. Look at
    **My PRs** in each style.
    Expect: the failing part blinks between two reds, every half second. In Signal, the key blinks, and its band
    stays dark red. In Scoreboard, the failing tile and the band blink. In Ledger, the failing row blinks. The blink
    goes on for as long as the PR fails. A PR key pulses for 5 minutes only.
34. Find a PR that is not a draft and whose checks run. If there is none, run the checks of one again, on GitHub or
    in your CI tool, and wait up to a minute. Look at **My PRs** in each style.
    Expect: the amber part has moving stripes. It grows as checks finish. In Signal, the key is amber with stripes
    when running is the first problem, and its band stays dark amber. When the first problem is conflicts, the band
    has the stripes. In Scoreboard, the running tile has stripes, and so does the band while no PR fails. In Ledger,
    the running row has stripes.

Now set both styles to Signal. The later steps describe Signal. You pick your own style
[after the test](#after-the-test).

### Deploy

Your first press of **My PRs** installed **PR Vitals - My PRs** in step 2.15. If **PR Vitals - Deploy** is already
in the profile list, Stream Deck does not ask in step 2.37. Then mark steps 2.37 and 2.38 not tested.

35. Press **My PRs**.
    Expect: no question. The deck switches to **PR Vitals - My PRs** at once.
36. Press **Back**.
    Expect: the deck returns to your own profile, on the page that you left.
37. Press **Deploy**. This is its first press.
    Expect: in the Stream Deck window, Stream Deck asks to install the profile **PR Vitals - Deploy**.
38. Accept.
    Expect: the deck switches to **PR Vitals - Deploy**. If it does not switch, press **Deploy** again, and write it
    down.
39. Look at the top left key.
    Expect: a chevron, and "Back / deploy".
40. Press **Back**. Then press **Deploy** again.
    Expect: **Back** returns to your own profile. The second press of **Deploy** switches to **PR Vitals - Deploy**
    with no question. Stay there.

Steps 2.41 to 2.43 need a day on which none of your PRs is approved. If one is approved, mark them not tested and go
to step 2.44.

41. Look at the keys of **PR Vitals - Deploy**. Compare them with the right deck of
    [the Deploy image](../images/deploy-keys.svg).
    Expect: the key to the right of Back shows a merge sign and "Nothing / approved yet". The other 30 keys show
    "No PR".
42. Press "Nothing / approved yet".
    Expect: GitHub opens the list of your open PRs that are approved. The list is empty.
43. Press **Back**. Look at **Deploy** in Signal.
    Expect: only "0" and "approved". There is no chip and no "in review" count.
44. Do this step only if one of your PRs is approved, or gets approved during the test. Otherwise, mark it not
    tested. The PR is ready when it is approved, up to date with its base, without conflicts, and its pipeline passed.
    Its base must be the default branch of the repo. Wait up to a minute after the approval.
    Expect:
    - On **PR Vitals - Deploy**, the PR is on the first key after Back. Its background is green, and its band is dark
      green. Ready PRs come before approved PRs that are blocked.
    - **Deploy** in Signal turns green. It shows "1" and "ready", with "Deploy" and "1" in the band.
    - If the approved PR is behind its base, its key is dark grey and "behind main" flashes on the bottom line.
      **Deploy** in Signal is dark purple, with "1" and "behind".

The overflow key on **PR Vitals - Deploy** needs more than 31 approved PRs. Mark it not tested. Step 2.19 checks the
same "+N / more PRs / on GitHub" key on **PR Vitals - My PRs**.

### Review

45. Drag **Review** from the action list onto the test page. Drop it on a PR slot key.
    Expect: within a few seconds, "Loading" with three dots, then the count, with "Review" and the GitHub mark in the
    band. When no pull request waits for you, the key is grey and shows "0 / to review". When some wait, it is blue
    and shows their number and "to review". Compare it with [the summary image](../images/summary-states.svg).
46. On GitHub, search `is:pr is:open user-review-requested:@me draft:false archived:false`.
    Expect: the key shows the same number, unless **Show PRs from** hides an owner of those pull requests.
47. Ask a colleague to request your review on a GitHub pull request. If nobody can, mark steps 2.47 and 2.48 not
    tested. Wait up to a minute.
    Expect: the count goes up by 1, and the key is blue.
48. Submit a review on that pull request, for example an approval. Wait up to a minute.
    Expect: the count goes down by 1.
49. Press **Review**. This is its first press.
    Expect: Stream Deck asks to install the profile **PR Vitals - Review**. Accept. The deck shows Back at the top
    left, with "review" under it, and the waiting pull requests in the other keys, newest first. With none, the key
    to the right of Back shows "Nothing / to review". Press that key: the browser opens
    `https://github.com/pulls/review-requested`. Press a pull request key: the browser opens the pull request.
    Press **Back**.
50. Click **Review** in the Stream Deck window. Under **Style**, click Scoreboard, then Ledger, then Signal.
    Expect: a card with the Review face and the text "Counts the pull requests that wait for your review". The key
    changes at once with each click.

## 3. One account, Bitbucket only

Now you remove the GitHub token and paste the Bitbucket token. This is the path of a user with a Bitbucket account
only. The plugin must look and work as the Bitbucket plugin did: no **Account** setting, no host chip, and no host
name on a key. You need the copy of your Bitbucket token from section 0.

1. Click **My PRs** in the Stream Deck window, and press the **Account** tab. Select all the text in the GitHub
   **Token** and delete it. Wait a second.
   Expect: no token is set now. Within a few seconds, the first PR slot key shows a key sign, "Add a / token" and
   "press to fix". The other PR slot keys show "No PR". **My PRs**, **Deploy** and **Review** show their band, a key
   sign and "Add a / token". Their band has no cap. The footer says `Add a GitHub or a Bitbucket token`. The
   **Account** tab has an amber dot. The **Jira** part is hidden.
2. Press the first PR slot key.
   Expect: the browser opens the token steps of the docs:
   `https://github.com/Nocture/pr-vitals-streamdeck/blob/main/docs/tokens.md`.
3. Paste your Bitbucket token in the **Token** under **Bitbucket**. Wait a second.
   Expect: `Checking...`, then `✓ <your name> · <your email>` below the field. Within a few seconds, the PR slot keys
   show your Bitbucket pull requests. **My PRs**, **Deploy** and **Review** have a blue cap at the right end of
   their band. **Review** can show "Loading" for some minutes, until the first review scan is complete. No PR key has
   a host chip. The GitHub part shows an empty **Token** and its three steps. The **Jira** part shows again.
4. Look at the footer.
   Expect: a green dot and a line such as `<your name> · updated 14:03 · every 60 s`. The line does not name
   Bitbucket. The interval follows the calls of the last update: one per workspace, one per open pull request, and
   one per merge check that the plugin asked for. With more than 10 calls, the interval is 2 min or more. The first
   update after a new token asks for every merge check, so the interval can be longer once and then go back.
5. Press the **This key** tab.
   Expect: no **Account** part.
6. Press the **Account** tab. Look at **Site** under **Jira**.
   Expect: your Jira site with `· found`. The plugin now has only the names of your Bitbucket workspaces to try. When
   no workspace name matches your site, **Site** is a text field that says `The plugin found no Jira site. Type yours.`
   Then type your site and wait two seconds. If you typed a site before, the field shows it. Below the Jira
   **Token**: `✓ Done tick on · <N> projects`. Each Bitbucket PR with a resolved ticket shows a white tick.
7. Press the **All keys** tab. Look for **Show PRs from**. It shows only when you belong to two or more workspaces.
   Without it, mark steps 3.7 and 3.8 not tested.
   Expect: no heading above the chips. One chip for each of your workspaces, each one ticked. Untick the workspace
   of your PRs. Within a few seconds, every PR slot key shows "No PR", unless you have PRs in other workspaces.
   Without such PRs, **My PRs** shows "0" and "no PRs", with "0" in its band.
8. Tick the workspace again.
   Expect: within a few seconds, the keys show your PRs again.
9. Press **My PRs** on the deck.
   Expect: no question, because step 2.16 installed the profile. The deck switches to **PR Vitals - My PRs** at once.
   The top left key says "Back / my PRs". The other keys show your Bitbucket pull requests, newest created first.
   The faces follow step 2.20. No key has a host chip.
10. Look at the last key, at the bottom right. Press it. This step needs more than 31 open PRs. With fewer, mark it
    not tested.
    Expect: "+N / more PRs / on Bitbucket". The press opens `https://bitbucket.org/dashboard/pullrequests`. Expect a
    page with your pull requests.
11. Find a PR with conflicts, and one that is approved but behind its base branch. If there is none, mark this step
    not tested.
    Expect: as in step 2.22. "Behind" needs a repository with the merge check for commits behind the destination
    branch. Without one, mark that half not tested.
12. Press a key with a ticket. Then press it again before the countdown ends.
    Expect: the first press opens the PR on Bitbucket. The second press opens the ticket on your Jira site.
13. Press **Back**. Then press **Deploy**.
    Expect: the deck switches to **PR Vitals - Deploy** at once, with "Back / deploy". It shows your approved
    Bitbucket PRs, ready ones first. An approved PR needs as many approvals as its repository asks for. With none,
    the key to the right of Back shows "Nothing / approved yet". Press it: the browser opens
    `https://bitbucket.org/dashboard/pullrequests`. Press **Back**.
14. Look at **Review**. Wait until it shows a count. That can take up to 5 minutes, or longer in a big workspace:
    see [The review scan](../how-it-works.md#the-review-scan). Then press it.
    Expect: the count of the Bitbucket PRs that wait for your review, with a blue cap. The press switches to
    **PR Vitals - Review** at once, with "Back / review". The waiting PRs are on the other keys, newest first. With
    none, the key to the right of Back shows "Nothing / to review". Press it: the browser opens
    `https://bitbucket.org/dashboard/pullrequests`. Press **Back**.

## 4. Two accounts, keys for all accounts

Now you add the GitHub token again, so both accounts are set up. No key of the test page has an account choice yet,
so each key shows all accounts. You need the copy of your GitHub token.

1. In the settings, press the **Account** tab. Paste your GitHub token in the GitHub **Token**, from your copy. Wait
   a second.
   Expect: `✓ <your login> · <your email>` below the GitHub **Token**. The Bitbucket line stays. The footer has two
   lines, each with its host first: `GitHub · <your login> · updated 14:03 · every 60 s` and
   `Bitbucket · <your name> · updated 14:03 · every 60 s`. The Jira part stays: `✓ Done tick on · <N> projects`.
   For a moment, keys can show "GitHub" and "loading".
2. Press the **This key** tab of **My PRs**.
   Expect: an **Account** part with **All accounts**, **GitHub** and **Bitbucket**. **All accounts** is selected.
   Below it: `A press opens the list for this account.`
3. Click a PR slot key of the test page in the Stream Deck window.
   Expect: an **Account** part with four choices: **All accounts**, **GitHub**, **Bitbucket** and
   **The key that opened this list**. **All accounts** is selected: a key from before the update has no choice, so
   it shows all accounts.
4. Look at **My PRs**, **Deploy** and **Review**.
   Expect: no cap at the right end of the band. The counts add both hosts. The total of **My PRs** is the GitHub
   total of section 2 plus the Bitbucket total of section 3, if no PR opened or closed since.
5. Look at the PR slot keys of the test page.
   Expect: the PRs of both hosts in one order, newest created first. Each key has a host chip at the right end of its
   bottom line: "GH" on a light chip for GitHub, "BB" on a blue chip for Bitbucket. When you have more PRs than
   keys, the last key shows "+N / more PRs" with no host under it. Press it: the browser opens two tabs, your open
   PRs on GitHub and your Bitbucket dashboard.
6. Open the accounts image. In WSL: `explorer.exe "$(wslpath -w docs/images/accounts.svg)"`. Compare it with the
   keys.
   Expect: the keys look like the image. Write down whether you can read the host chips and the caps on the deck, and
   whether they should stay as they are.
7. Press **My PRs**.
   Expect: the deck switches to **PR Vitals - My PRs**. Back says "Back / my PRs", with no host. The PRs of both
   hosts are mixed, newest created first, and each one has its host chip. Press **Back**.
8. Press **Deploy**.
   Expect: **PR Vitals - Deploy** with the approved PRs of both hosts. Ready PRs come first, then the others. In each
   group, the newest created PR comes first. Each key has its host chip. Back says "Back / deploy". With no approved PR
   on either host, the key to the right of Back shows "Nothing / approved yet". Press it: the browser opens two
   tabs, your approved PRs on GitHub and your Bitbucket dashboard. Press **Back**.
9. Press **Review**.
   Expect: **PR Vitals - Review** with the waiting PRs of both hosts, newest first, each with its host chip. With none,
   the key to the right of Back shows "Nothing / to review". Press it: the browser opens two tabs,
   `https://github.com/pulls/review-requested` and your Bitbucket dashboard. Press **Back**.
10. Press the **All keys** tab. Look at **Show PRs from**.
    Expect: two headings, **GitHub** and **Bitbucket**. Under GitHub: `<your login> (your own repos)` and your
    organisations, with their ticks of section 2. Under Bitbucket: your workspaces, with their ticks of section 3.
    Untick the workspace of your Bitbucket PRs. Within a few seconds, the Bitbucket PRs leave the keys. The GitHub
    PRs stay.
11. Tick the workspace again.
    Expect: within a few seconds, the Bitbucket PRs come back.

## 5. An account per key, and the lists that follow

1. Drag **My PRs** from the action list onto a PR slot key of the test page. Click one **My PRs** key and select
   **GitHub** under **Account**. Click the other one and select **Bitbucket**.
   Expect: the two keys show different counts: the counts of sections 2 and 3. The key for GitHub has the GitHub
   mark at the right end of its band. The key for Bitbucket has a blue cap there.
2. Press the **My PRs** key for GitHub.
   Expect: **PR Vitals - My PRs** with GitHub PRs only, and no host chip. Back says "Back / my PRs · GitHub". When you
   have more GitHub PRs than keys, the last key says "on GitHub" under its count. Press **Back**.
3. Press the **My PRs** key for Bitbucket.
   Expect: Bitbucket PRs only, and no host chip. Back says "Back / my PRs · Bitbucket". Press **Back**.
4. Click **Review** and select **GitHub** under **Account**. Press **Review**. Then press **Back**, click **Review**
   again and select **All accounts**.
   Expect: with **GitHub**, the count of step 2.45 and the GitHub mark. The press opens GitHub PRs only, with
   "Back / review · GitHub". With **All accounts**, the count of both hosts again, and no cap.
5. Click two PR slot keys of the test page, one after the other. Select **Bitbucket** under **Account** for each.
   Expect: the two keys form their own group. The first of them, in key order, shows your newest Bitbucket PR, with
   no host chip. The second shows the next one, or "+N / more PRs / on Bitbucket" when you have more than two. The
   other PR slots keep the list of all accounts, with host chips. They fill from the newest PR again, so one PR can
   show on two keys. See [How slots share a list](../how-it-works.md#how-slots-share-a-list).
6. Select **All accounts** for both keys again.
   Expect: all the PR slots show one list again, with host chips.
7. A host gets calls only while a key that shows it is on screen. In WSL, run `date -u +%H:%M` and note the time.
   Press the **My PRs** key for GitHub. The deck now shows GitHub keys only. Stay on this list for 10 minutes. If you
   have more decks, keep them free of keys for Bitbucket and for all accounts during that time. Then click **Back**
   in the Stream Deck window, and look at the footer of its settings.
   Expect: the GitHub line shows an update time from the last minute. The Bitbucket line still shows the time from
   before your press. In WSL, run `rg "Bitbucket" "$LOGS/com.nocture.prvitals.0.log" | tail -n 3`: no line has a time
   after the time that you noted. The log has a line only for a failed call, so the footer is the main check. Press
   **Back** on the deck.

## 6. A list opened by hand

The slots of a list profile follow the summary key that last opened that list on the deck. A list that you open
from the profile list shows the same account.

1. Press the **My PRs** key for Bitbucket. Then press **Back**.
   Expect: the list of Bitbucket PRs, then your own profile.
2. Open the profile list at the top of the Stream Deck window, and select **PR Vitals - My PRs**. Press no key.
   Expect: the deck shows Bitbucket PRs only. Back says "Back / my PRs · Bitbucket".
3. Press **Back**.
   Expect: the deck returns to your own profile. If it does not, select your own profile in the profile list, and
   write it down.
4. Select **PR Vitals - Deploy** in the profile list.
   Expect: the approved PRs of both hosts, with host chips, and "Back / deploy". Each list keeps the account of its own
   summary key, and the last press of **Deploy** was the key for all accounts. Press **Back**, or select your own
   profile.

## 7. A restart while a list is open

1. Press the **My PRs** key for Bitbucket. Then right-click the Stream Deck icon in the notification area of the
   Windows taskbar, and quit Stream Deck. Start Stream Deck again.
   Expect: when the deck shows **PR Vitals - My PRs** again, its keys show Bitbucket PRs only, and Back says
   "Back / my PRs · Bitbucket". The keys can show "No PR" for a few seconds first. If Stream Deck starts on another
   profile, select **PR Vitals - My PRs** in the profile list. Write down which profile Stream Deck showed at the
   start.
2. Press **Back**.
   Expect: the deck returns to your own profile. If it does not, select your own profile in the profile list, and
   write it down.

The restart began a new log. The log of the time before the restart is now `com.nocture.prvitals.1.log`.

## 8. One host with a wrong token

Do this on the test page. It has **My PRs** for GitHub, **My PRs** for Bitbucket, and **Deploy**, **Review** and the
PR slots for all accounts. You need the copies of both tokens.

1. In the settings, press the **Account** tab. Select all the text in the Bitbucket **Token**. Paste `ATATT_wrong` in
   its place. Wait a second.
   Expect: within a few seconds:
   - The line below the Bitbucket **Token** says `Bitbucket refused the token.`, and three steps to make a token
     follow. The footer line of Bitbucket has an amber dot and `Bitbucket refused the token`. The **Account** tab has
     an amber dot.
   - **My PRs** for GitHub does not change.
   - **My PRs** for Bitbucket shows its band, a key sign and "Token / expired", as in a plugin for Bitbucket alone.
   - **Deploy** and **Review** show their GitHub counts and a taller strip at the bottom: "Bitbucket" on one line,
     "token expired" below it. They are not dimmed.
   - The PR slots show GitHub PRs only, each with its "GH" host chip. The last PR slot key is dark with a dashed frame,
     and says "Bitbucket / token expired / press to fix". When you have more GitHub PRs than the other keys, the key
     before it shows "+N / more PRs".
   - The plugin looks for the Jira site and the email again, now with the GitHub token alone. If your site or your
     email comes only from Bitbucket, the **Jira** part shows a problem and the ticks go. Write down what it shows.
     Step 8.6 brings it back.
2. Look at the strip of **Deploy** from where you sit.
   Expect: you can read both lines. Write down whether the two-line notice is easy to read on the deck.
3. Press the last PR slot key, with "press to fix".
   Expect: the browser opens Atlassian's API token page, `https://id.atlassian.com/manage-profile/security/api-tokens`.
   Do not make a token.
4. Press **My PRs** for Bitbucket.
   Expect: the same Atlassian page opens. The deck does not switch to another profile.
5. Press **Deploy**.
   Expect: the deck switches to **PR Vitals - Deploy**. The strip does not stop the press. The list shows your
   approved GitHub PRs, and its last key is the Bitbucket notice. Without an approved GitHub PR, the key to the right
   of Back shows "Nothing / approved yet". Press **Back**.
6. Paste your Bitbucket token back in the Bitbucket **Token**, from your copy. Wait a second.
   Expect: within a few seconds, the keys look as before step 8.1. The `✓` line comes back below the field, and the
   **Jira** part is as before step 8.1. **Review** shows the GitHub count with "Bitbucket / loading" in its strip,
   until the first review scan with the token is complete. That can take some minutes. The log has a line from step
   8.1 that starts with `Bitbucket poll failed:` and gives the reason from Bitbucket, such as
   `Token is invalid, expired, or not supported for this endpoint.`
7. Make a second Bitbucket token as in [The Bitbucket token](../tokens.md#the-bitbucket-token), but without
   `read:pullrequest:bitbucket`. Paste it in the Bitbucket **Token**. Wait a second.
   Expect: within a few seconds, **My PRs** for Bitbucket shows "Token / no access". The line below the field says
   `The token lacks the scope read:pullrequest:bitbucket`. The strip of **Deploy** says "Bitbucket token" on one line
   and "no access" below it, because the text does not fit on one line. The last PR slot key says
   "Bitbucket / token no access / press to fix".
8. Paste your good Bitbucket token back, from your copy. Wait a second.
   Expect: within a few seconds, the keys show your PRs again. Delete the second token on Atlassian's page.
9. Select all the text in the GitHub **Token**. Paste `ghp_wrong` in its place. Wait a second.
   Expect: within a few seconds:
   - The line below the GitHub **Token** says `GitHub refused the token.`, and three steps to make a token follow.
     The footer line of GitHub has an amber dot and `GitHub refused the token`.
   - **My PRs** for GitHub shows "Token / expired". **My PRs** for Bitbucket does not change.
   - **Deploy** and **Review** show their Bitbucket counts, with "GitHub / token expired" in the strip.
   - The PR slots show Bitbucket PRs only, each with its "BB" host chip. The last PR slot key says
     "GitHub / token expired / press to fix".
   - The plugin looks for the Jira site and the email again, now with the Bitbucket token alone.
10. Under the three steps of GitHub, press **Open the token page**.
    Expect: the browser opens GitHub's page for a new classic token. **Note** says `Stream Deck PR Vitals`. **repo**,
    **read:org** and **user:email** are ticked, and no other scope is. Do not make a token.
11. Press the last PR slot key. Then press **My PRs** for GitHub.
    Expect: each press opens the same GitHub page as in step 8.10. The deck does not switch to another profile. Do
    not make a token.
12. Paste your GitHub token back in the GitHub **Token**, from your copy. Wait a second.
    Expect: within a few seconds, the keys show your PRs again. The `✓` line comes back below the field. The log has
    the line `GitHub poll failed after <n> s: Unauthorized` from step 8.9.
13. Select all the text in the Bitbucket **Token** and delete it. Wait a second.
    Expect: the plugin looks as in section 2. The **This key** tab of **My PRs** has no **Account** part. The PR
    slots show GitHub PRs only, with no host chip. **Deploy**, **Review** and **My PRs** for GitHub have the GitHub
    mark. The footer has one line, with no host name. **My PRs** for Bitbucket shows a key sign and
    "Add Bitbucket / token". The page shows no **Account** part, so you cannot set that key back here.
    [Troubleshooting](../troubleshooting.md) gives the ways out. The **Jira** part checks again with the GitHub token
    alone, as in step 8.1.
14. Press **My PRs** for Bitbucket.
    Expect: the Atlassian token page opens.
15. Paste your Bitbucket token back, from your copy. Wait a second.
    Expect: within a few seconds, the keys look as before step 8.1. **My PRs** for Bitbucket shows its count again.

## 9. Offline

Do this on the test page, with the keys of section 8.

1. Disconnect the PC from the network: turn on airplane mode, or unplug the cable. Wait 2 minutes. When the footer
   shows a Bitbucket interval above 60 s, wait two of those intervals.
   Expect:
   - Every PR key shows "offline <age>" in amber on its bottom line. The host chip stays. The age is the whole minutes
     since the host of the PR last answered, rounded down. The first failed update adds no notice, so the first
     notice can say "offline 1m" or "offline 2m". The age goes up by one about every minute.
   - **My PRs** for GitHub and **My PRs** for Bitbucket are dimmed. Their band is not dimmed: it is grey, with no
     number. A strip at the bottom shows "offline <age>" on one line. The dimmed keys stand still: no blink and no
     stripes.
   - **Deploy** is dimmed too. Its strip has two lines: "GitHub" and "offline <age>". While only one host is
     offline, the key is not dimmed, and the strip names that host. **Review** can take some minutes longer, because
     the review scan of Bitbucket runs at most every 5 minutes.
   - The keys keep the last PRs. The keys with a tick keep it.
   - The log has the line `GitHub poll failed after <n> s: fetch failed` once a minute, and a line that starts with
     `GitHub review search failed`. For Bitbucket, each failed call has a line
     `Bitbucket call failed after <n> s: fetch failed`, and each failed update ends with
     `Bitbucket poll failed: fetch failed`.
2. Connect the network again.
   Expect: within a minute, or one Bitbucket interval, the notices go away. Each PR key shows its repo again, or its
   review problem, such as "changes asked" or "behind main". The summary keys are bright again.

## 10. A rate limit on each host

You cannot make a host limit the plugin by hand. The plugin plans its calls to stay below the limit of each host.
Mark this section not tested.

If a limit happens one day:

- The PR keys of that host show "paused to 14:05" on the bottom line. At 14:05, the plugin calls that host again.
  GitHub gives that time. For Bitbucket, see [When it updates](../how-it-works.md#bitbucket).
- A summary key for that host alone is dimmed, with a pause sign and "until 14:05".
- A key for all accounts keeps the PRs of the other host. Its strip names the paused host, with the pause sign and
  "until 14:05" below it.
- The log has a line such as `GitHub poll failed after 0.4 s: GitHub rate limit until 2026-01-15T14:05:00.000Z`, or
  `Bitbucket poll failed: Bitbucket rate limit until 2026-01-15T14:05:00.000Z`. The time in the log is UTC. To find
  the line, run `rg "rate limit until" "$LOGS"`.
- The other host keeps its updates. After that time, the keys of the paused host update again.

## 11. Sleep and wake

1. Click **Review** and select **Bitbucket** under **Account**. Note which keys have a white tick. Put the PC to sleep
   for at least 20 minutes, for example over lunch. Then wake it, and look at the keys at once.
   Expect: while the network comes back, the keys can show the offline faces for a short time. The PR keys show
   "offline <age>", such as "offline 20m". After a sleep of more than 60 minutes, the age is in hours, such as
   "offline 1h". **My PRs** for GitHub and for Bitbucket show the dimmed face of step 9.1: the band is grey, and the
   text in the strip is whole. **Deploy** names a host in its strip. If you did not see these faces, mark this step
   not tested.
2. Look at **Review** at once after the wake.
   Expect: in a workspace with up to about 30 repositories, a fresh count within seconds. In a bigger one, the key
   is dimmed and says how old its count is, such as "20m old", until the scan is complete. Leave **Review** set to
   **Bitbucket** for section 13.
3. Wait a minute after the network is back.
   Expect: the PR keys show your PRs, with no "offline" notice. The summary keys are bright. Both footer lines of the
   settings show an update time after the wake.
4. Look at the ticks.
   Expect: the keys that had a tick have it. If a tick went just after the wake, it is back within two minutes.

## 12. Jira with two accounts

Both tokens are set. The plugin looks for the Jira site and the email with both accounts. It tries what Bitbucket
gives first, because Bitbucket and Jira share your Atlassian account.
[What the plugin finds by itself](../tokens.md#what-the-plugin-finds-by-itself) has the rule. Step 8.1 showed what
Jira does while one host token fails.

1. In the settings, press the **Account** tab. Look at **Site** under **Jira**.
   Expect: your Jira site with `· found`. If you typed a site, the field shows it.
2. Look below the Jira **Token**. If an **Email** field shows the email that you typed, clear it, and wait two
   seconds.
   Expect: `✓ Done tick on · <N> projects`, and no **Email** field. Jira takes the email of your Bitbucket account,
   also when your GitHub email is a personal one. If Jira refuses, type the email of your Atlassian account again,
   and write it down.
3. Find a resolved ticket on a GitHub PR and one on a Bitbucket PR. If there is none, mark this step not tested.
   Expect: both keys show the white tick.
4. Press a GitHub PR with a ticket twice, within 3 seconds. Do the same with a Bitbucket PR with a ticket.
   Expect: both tickets open on the same Jira site.
5. Add an `x` at the end of the Jira **Token**. Wait a second.
   Expect: within a few seconds, no key shows a tick, on either host. The line below the field says
   `Jira refused the token. Check the token and its scope read:jira-work, or the email below.` The **Email** field
   shows. The **Account** tab has an amber dot.
6. Press a key with a ticket. Then press it again before the countdown ends.
   Expect: the second press opens the ticket, because that needs no Jira token.
7. Remove the `x`. Wait a second.
   Expect: `✓ Done tick on · <N> projects`. Within a few seconds, the keys of resolved tickets show their tick again.
   The **Email** field hides, unless you typed an email.

## 13. The review scan of Bitbucket

GitHub finds your review requests with one search. Bitbucket has no such call, so the plugin scans your repositories.
[The review scan](../how-it-works.md#the-review-scan) has the rules.

1. Click **Review**. Under **Account**, **Bitbucket** is still selected from step 11.1. If it is not, select it.
   Expect: the count of the Bitbucket PRs that wait for your review, as in step 3.14, with a blue cap.
2. On bitbucket.org, count the open pull requests where you are a reviewer, that are not drafts, and that you did not
   approve and did not ask changes on.
   Expect: the key shows the same number.
3. Ask a colleague to add you as a reviewer on a pull request. If nobody can, mark steps 13.3 and 13.4 not tested.
   Wait up to 5 minutes, or longer in a big workspace.
   Expect: the count goes up by 1, and the key is blue.
4. Approve that pull request on Bitbucket. Wait up to 5 minutes.
   Expect: the count goes down by 1.
5. Press the **My PRs** key for GitHub, then **Back**, within a minute.
   Expect: **Review** shows its count at once, without "Loading".
6. Click **Review** and select **All accounts** under **Account**.
   Expect: the count of both hosts, and no cap.

## 14. The log holds no token

1. In WSL, run `rg -c "ghp_|github_pat_|ATATT" "$LOGS"`. On Windows, open each log in a text editor and search for
   the same texts.
   Expect: nothing is found. `ghp_` and `github_pat_` start GitHub tokens. `ATATT` starts Atlassian tokens: the
   Bitbucket token and the Jira token both start with it. The wrong tokens of section 8 start with `ghp_` and `ATATT`
   too, so this step also shows that the plugin did not log them.

## 15. Check a token with the script

`scripts/check-token.mjs` prints what the plugin reads for one pull request. The script never prints the token.

1. In WSL, run the script from the repository folder, without arguments:

   ```bash
   source scripts/use-node.sh
   node scripts/check-token.mjs
   ```

   Expect: the usage text, with one line for each host:

   ```
   Usage:
     GITHUB_TOKEN=... node scripts/check-token.mjs github <owner>/<repo> <number>
     BITBUCKET_TOKEN=... node scripts/check-token.mjs bitbucket <workspace>/<repo> <number>
   ```

2. Check the GitHub token on one of your GitHub PRs. `read -rs` hides the token while you paste it.

   ```bash
   read -rs GITHUB_TOKEN && export GITHUB_TOKEN
   node scripts/check-token.mjs github <owner>/<repo> <PR number>
   unset GITHUB_TOKEN
   ```

   Expect: the pipeline state, and the number of checks of each type and state. The counts depend on the pull
   request. For example:

   ```
   Pipeline        SUCCESS
   CheckRun        5 SUCCESS       (check runs, such as GitHub Actions jobs)
   StatusContext   2 SUCCESS       (commit statuses, such as the builds of a CI server)
   ```

   If you see an error instead:
   - `Unauthorized` or `Bad credentials`: the token is wrong, or it expired.
   - `Could not resolve to a Repository`: the token lacks the `repo` scope.
   - A message that names SAML: the token is not authorised for the single sign-on of the organisation.
3. Check the Bitbucket token on one of your Bitbucket PRs.

   ```bash
   read -rs BITBUCKET_TOKEN && export BITBUCKET_TOKEN
   node scripts/check-token.mjs bitbucket <workspace>/<repo> <PR number>
   unset BITBUCKET_TOKEN
   ```

   Expect: a `Builds` line with the build statuses, then one line for each mergeability check. The checks depend on
   the repository. For example:

   ```
   Builds                  1 SUCCESSFUL
   pullrequest_state_check PASSED
   current_user_permission_check   PASSED
   git_mergeability_check  PASSED (clean)
   minimum_approvals       FAILED
   ```

   If you see an error instead:
   - `Bitbucket error 401`: the token is wrong, or it expired.
   - `the token lacks ...`: the token needs that scope.

## After the test

- In the settings of **My PRs**, **Deploy** and **Review**, click the style that you want to keep. Set the
  **Account** of each key the way that you want it.
- To put back the PR slot keys of steps 2.45 and 5.1, drag **PR slot** from the action list onto **Review** and
  onto the second **My PRs** key. The new slot keys fill themselves, for all accounts.
- Delete the old list profiles of GitHub PR Vitals from the profile list: **PR Vitals**, **PR Deploy** and
  **PR Review**.
- If PR Vitals for Bitbucket is installed, do the steps "From PR Vitals for Bitbucket" of
  [Updating](../../README.md#updating). Write down each step that is wrong or missing.
- If a profile broke during the test, quit Stream Deck, put back the copy of `ProfilesV3` from step 0.1, and start
  Stream Deck again.

## What to report

When you report the result of this test, include:

- The number of each step that failed, and of each step that you did not test.
- For each failed step: what the key showed. A photo helps.
- What you decided in steps 4.6 and 8.2: whether the host chip, the caps and the two-line notice stay as they are.
- What the **Jira** part showed in step 8.1.
- The logs of the test: `com.nocture.prvitals.0.log`, and `com.nocture.prvitals.1.log` for the time before the
  restart of section 7. If Stream Deck restarted more often, also include the older logs. Do section 14 first, so
  that you know the logs hold no token. A log can name your repositories, so read it before you share it.
