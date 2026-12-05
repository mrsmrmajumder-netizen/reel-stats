# Reel Stats: setup guide

## Step 1: YouTube API key banao (5 minute, free)
1. PC te https://console.cloud.google.com e jao, Google account diye login koro.
2. Upore project dropdown e jao, **New Project** e tap koro, nam dao `reel-stats`, tarpor **Create**.
3. Bam menu theke **APIs & Services**, tarpor **Library** e jao. "YouTube Data API v3" search koro, tarpor **Enable**.
4. **APIs & Services**, tarpor **Credentials** e jao, tarpor **+ Create credentials**, tarpor **API key**.
5. Key toiri hole **Edit API key** e jao, tarpor **API restrictions**, tarpor **Restrict key**. Shudhu **YouTube Data API v3** tik dao, tarpor **Save**.
6. Key ta copy kore kothao gopone rakho. Kauke pathabe na, chat eo na.

## Step 2: PC te test (optional, kintu bhalo)
1. `F:\Prothoma\reel-dashboard` folder e Notepad diye notun file banao, nam `.env` (shudhu .env, .txt na).
2. Vitore likho:
   ```
   YT_API_KEY=tomar_key_ekhane
   YT_CHANNEL=@tomar_channel_handle
   ```
3. Save koro, tarpor Claude ke bolo "env ready".

## Step 3: GitHub e rakho, Netlify ke GitHub er sathe jore dao (ekbar-i)
1. https://github.com e login koro, tarpor **+**, tarpor **New repository**. Nam: `reel-stats`, **Private**, tarpor **Create repository**.
2. Notun repo te **uploading an existing file** link e click koro.
3. `F:\Prothoma\reel-stats-upload` folder er **vitorer shob kichu** select kore browser e tene ano, tarpor **Commit changes**.
4. https://app.netlify.com e jao: **Add new project**, tarpor **Import an existing project**, tarpor **GitHub**, tarpor `reel-stats` repo.
5. Build command faka rakho. Publish directory `public` (nije theke ashbe). Tarpor **Deploy**.
6. Ekhon theke GitHub e kono file bodlalei Netlify nije theke notun version chalu korbe.
7. Netlify te jao: **Site configuration**, tarpor **Environment variables**, tarpor **Add a variable**:
   - `YT_API_KEY` = tomar key (Scopes e **Functions** thakte hobe; "Contains secret values" tik dao)
   - `YT_CHANNEL` = `@tomar_channel_handle`
4. **Deploys**, tarpor **Trigger deploy**, tarpor **Deploy site** (variable boshanor por ekbar redeploy lage).

## Step 4: Phone e app er moto rakho
1. Phone er Chrome e site er link kholo (jemon `https://reel-stats-xyz.netlify.app`).
2. Upore dane **⋮**, tarpor **Add to Home screen**, tarpor **Install**.
3. Ekhon home screen e "Reel Stats" icon thakbe. PC bondho thakleo chalbe.

## Step 5: Instagram ar Facebook (Meta token)
Ekta Page token diye FB Page er reel ar Page e link kora Instagram, dutoi ashe.

**A. Instagram ready koro**
1. Instagram e **☰**, tarpor **Settings and activity**, tarpor **Account type and tools**, tarpor **Switch to professional account**, tarpor **Creator**.
2. Instagram e **Edit profile**, tarpor **Page**, tarpor tomar FB Page connect koro.

**B. Meta app banao**
1. https://developers.facebook.com e jao, je FB account Page chalay seta diye login koro. Prothombar hole developer hishebe register koro.
2. **My Apps**, tarpor **Create app**. Nam: `Reel Stats`. Use case: **Other**, type: **Business**, tarpor create.

**C. Token neo**
1. **Tools**, tarpor **Graph API Explorer**. Dane **Meta App** e `Reel Stats` select koro.
2. **Permissions** e egulo add koro: `pages_show_list`, `pages_read_engagement`, `read_insights`, `instagram_basic`, `instagram_manage_insights`, `business_management`.
3. **Generate Access Token**. Popup e tomar Page ar Instagram account select kore allow koro.
4. Token copy koro, tarpor **Tools**, tarpor **Access Token Debugger** e paste koro, tarpor **Debug**. Niche **Extend Access Token** e click koro, notun token copy koro.
5. Graph API Explorer e phire jao. Access Token box e ei notun token paste koro. Query te likho `me/accounts?fields=name,access_token`, tarpor **Submit**.
6. Result e tomar Page er `access_token` copy koro. Etai **Page token**.
7. Access Token Debugger e Page token ta check koro: **Expires: Never** dekhale perfect.

**D. Token boshao**
1. PC te `.env` file e `# META_PAGE_TOKEN=...` line ta khuje sheshe `#` ar space muche dao, ar `=` er por Page token paste koro. Save koro.
2. Netlify te **Environment variables** e `META_PAGE_TOKEN` add koro (secret tik dao, scope Functions). Tarpor **Trigger deploy**.
