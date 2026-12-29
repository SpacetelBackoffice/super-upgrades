# Spacetel Non-CSP dashboard

A password-protected dashboard on Netlify. New data can be uploaded on the site itself or through GitHub.

## First-time setup

1. Create a new **private** repository on GitHub. Keep it private: the workbook in `data` contains employee IDs.
2. Unzip this project. In the repository choose **uploading an existing file**, drag in everything inside the `spacetel-dashboard` folder, and commit.
3. In Netlify choose **Add new project > Import an existing project > GitHub** and pick the repository. (Dragging the folder into Netlify won't work: the password check needs the GitHub build.)
4. In the Netlify project settings open **Environment variables** and add one named `ADMIN_PASSWORD`. Use at least 12 characters and don't reuse it anywhere else. If you can choose scopes, include Functions.
5. Open **Deploys** and trigger a new deploy so the variable takes effect.
6. Open the site, sign in with the admin password, choose **Update data**, and set the dashboard password.

**If an earlier version of this dashboard was already on Netlify:** its old deploys had no password and keep their own web addresses. Delete those old deploys in Netlify under **Deploys**.

## The two passwords

| | Who has it | What it opens | How to change it |
|---|---|---|---|
| Dashboard password | Everyone who views the dashboard | Viewing only | On the site: **Update data > Dashboard password**. It works at once and signs every viewer out. |
| Admin password | Only the people who upload | Viewing, uploading, changing the dashboard password | In Netlify: edit `ADMIN_PASSWORD`, then trigger a new deploy. This signs everyone out. |

Both are typed into the same sign-in box. After 10 wrong tries, sign-in pauses for 15 minutes on that connection. Viewers stay signed in for 30 days, admins for 12 hours.

Forgot the dashboard password? Sign in as admin and set a new one. Forgot the admin password? Change it in Netlify.

## Every day

**On the site (phone or laptop):** sign in as admin, choose **Update data**, pick the `.xlsx`, check the summary and press **Publish**. The dashboard updates straight away. To undo an upload, press **Remove** next to it.

The file is read on your own device. Only counts per store and day are sent, not employee IDs, BAN or CTN.

**Through GitHub:** open the `data` folder, choose **Add file > Upload files**, and commit. Netlify rebuilds by itself. Give each day its own file name, because the same name replaces the earlier file.

You can upload one day, several days, or the full running workbook:

- New days are added to the days already there.
- If a day is already on the dashboard, the newest file replaces it for the regions in that file. Days are never added twice. For site uploads, newest means the time of upload; for GitHub files, the time the workbook was last saved in Excel.
- A file must therefore hold the *complete* day for each region in it. The summary warns you when a file has fewer upgrades than the dashboard already shows.

## File format

The first sheet needs these column headings in row 1, in any order. Other columns are ignored.

`Location Code`, `Region`, `District Name`, `Area Managers`, `Store Names`, `Activity Date`, `Qty`, `CSP or NON CSP`

The last column must say `CSP`, `Non CSP` or `Non CSP (Walk-in BAN)`. The earlier name `Non CSP-New BAN` still works and counts as Walk-in BAN. If a row can't be read, nothing is published and the message names the row (on the site, or in the Netlify deploy log for GitHub uploads).

## Which stores are listed

With all regions, markets and stores selected, the store list shows the **Top 20 Stores** by Non-CSP %. Choosing any region, market or store lists every store in that choice with its rank.

## Changing store names

`config/store-names.json` maps a store number to the name to show. Stores not listed use the name in the workbook.

## Where uploads are kept

Site uploads are stored in Netlify Blobs, in this Netlify project. They stay when the site is redeployed and are lost if the Netlify project is deleted, so keep your own copy of the workbook. Deploy previews share the same data.
