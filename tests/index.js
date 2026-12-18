// Lets `node --test tests/` work on Node 22+, which treats a directory
// argument as a module path. Older versions find the *.test.js files themselves.
require('./engine.test.js');
require('./marks.test.js');
require('./lab.test.js');
require('./challenges.test.js');
require('./spell.test.js');
require('./tidy.test.js');
require('./inline.test.js');
require('./formats.test.js');
require('./account-api.test.mjs');
require('./vault-api.test.mjs');
require('./vault.test.js');
require('./keyring.test.js');
require('./account-keys.test.mjs');
require('./backup.test.js');
require('./store.test.js');
require('./items-sync.test.mjs');
require('./project.test.js');
require('./version.test.js');
require('./sync-safety.test.mjs');
require('./site.test.mjs');
require('./companion.test.js');
