// A `date` column is written from a Date's local day, and the app builds dates at UTC midnight:
// on a machine west of UTC they would be stored a day early. So the process runs in UTC whatever
// the machine says. A workspace's own day comes from its time zone, never from this one.
// Import it first.
process.env.TZ = 'UTC';
