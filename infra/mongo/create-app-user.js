// The API and the worker log in as this user. It can read and write the MedBook database and
// nothing else: it cannot see other databases, make users or stop the server.
const name = process.env.MONGO_DB_NAME;
db.getSiblingDB(name).createUser({
  user: 'medbook_app',
  pwd: process.env.MONGO_APP_PASSWORD,
  roles: [{ role: 'readWrite', db: name }],
});
