// Run the same browser regression against the remote trial overlay.
process.env.TCG_TEST_TRIAL = '1';
await import('./browser.integration.js');
