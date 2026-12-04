'use strict';

require('reflect-metadata');
const { createApiApplication, mountOpenApi } = require('../dist/bootstrap.js');

let appPromise;

async function getApp() {
  if (!appPromise) {
    appPromise = (async () => {
      const app = await createApiApplication();
      mountOpenApi(app);
      await app.getHttpAdapter().getInstance().ready();
      return app;
    })();
  }
  return appPromise;
}

module.exports = async function handler(request, response) {
  const app = await getApp();
  app.getHttpAdapter().getInstance().server.emit('request', request, response);
};
