export const CONTACT_EMAIL = 'hello@natet.org';

// Fyll i från Supabase → Project Settings → API ("Project URL" och "anon public"-nyckeln).
// Lämnas de tomma körs appen i demoläge: all data sparas bara i den här webbläsaren.
// Anon-nyckeln är gjord för att ligga i webbläsaren; behörigheter styrs av reglerna i supabase/setup.sql.
export const SUPABASE_URL = 'https://fzpicyaiosdrfjodsnmd.supabase.co';
export const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZ6cGljeWFpb3NkcmZqb2Rzbm1kIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUwODM2OTcsImV4cCI6MjExMDY1OTY5N30.xs9OT4VI8xL1I8gXs905LseK0OeGNcB8GMAULTEbWHY';

// Inloggning via andra konton. Varje leverantör måste också slås på i Supabase → Authentication → Sign In / Providers.
// Möjliga värden: 'google', 'apple'.
export const AUTH_PROVIDERS = ['google'];

// Googles egen inloggningsknapp (och One Tap-rutan) direkt på natet.org, i stället för omvägen via Supabase.
// Då står det natet.org i Googles ruta, inte fzpi….supabase.co. Fyll i "Client ID" från Google Cloud Console →
// Google Auth Platform → Clients (samma som i Supabase → Authentication → Providers → Google). Det är inte hemligt.
// I Google Cloud måste https://natet.org också stå under "Authorized JavaScript origins".
// Tomt = den vanliga knappen som går via Supabase.
export const GOOGLE_CLIENT_ID = '935989663000-ajkv8uf9goscnoddpirua7lufss4jt4r.apps.googleusercontent.com';

// Publik nyckel för push-notiser (den privata ligger bara i databasens app_settings, aldrig i koden).
export const VAPID_PUBLIC_KEY = 'BOFoj6zvGNLT7pK3VM1NZyLTdZwqi_UIogLfv_pma8XtjDfkisH0FuvByhR4AvVL7Vz1xZkJPWqg2c-OfsbqGnU';

// Den som skriver Grundprinciperna under Feedback (Åsa Isacson). Samma id står i databasen (is_principles_owner).
export const PRINCIPLES_OWNER = '052e7410-7946-4b86-8374-324ec679e327';

// Gruppen Nätet: en vanlig grupp, men med samma ring som Redaktionen.
export const EDITORIAL_RING = ['ece5e374-e3a2-4d9c-ab33-ef2da219dc4a'];
