# Continue on another PC

Needs Git, Node 22 or newer, and Docker Desktop (running). Use PowerShell.

## First time
```powershell
git clone https://github.com/siddhivmd/BadmintonLeagueSoftware.git
cd BadmintonLeagueSoftware
git switch room-bidding-and-ui-refresh
copy apps\api\.env.example apps\api\.env
copy apps\api\.env.test.example apps\api\.env.test
npm.cmd install
npm.cmd run db:up
npm.cmd run db:deploy -w api
$env:DATA_PASSWORD = "the data password"
npm.cmd run data:restore -w api
```
In `apps\api\.env`, replace the `JWT_ACCESS_SECRET` value with any long random text.
If `db:deploy` cannot connect, wait 10 seconds for the database to start and run it again.

## Every time
```powershell
npm.cmd run db:up
npm.cmd run dev:api     # window 1
npm.cmd run dev:web     # window 2, then open http://localhost:5173
```

## Moving newer data
The two PCs do not sync by themselves. On the PC with the newest data:
```powershell
$env:DATA_PASSWORD = "the data password"
npm.cmd run data:save -w api
git add data/league-data.enc
git commit -m "Update league data"
git push
```
`data:restore` only fills an empty database, so it never overwrites an auction.

## Privacy
This repository is public and the league data is about real people. `data/league-data.enc` is encrypted;
share its password privately and never commit it. The original PDF and Word files are inside it and are
restored to `data/source`. Pass them to `data:save` again to keep them in a new copy:
`npm.cmd run data:save -w api -- "..\..\data\source\B catagory.pdf"`.
