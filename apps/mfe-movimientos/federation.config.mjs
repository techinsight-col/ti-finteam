import {
  withNativeFederation,
  fromPackageJson,
} from '@angular-architects/native-federation/config';

export default withNativeFederation({
  name: 'mfe-movimientos',

  exposes: {
    './Component': './src/app/app.ts',
  },

  shared: fromPackageJson()
    .only(['@angular/*', 'rxjs', 'tslib', '@finteam/http-client'])
    .patch(['@angular/*'], {
      singleton: true,
      strictVersion: true,
      includeSecondaries: { keepAll: true },
    })
    .patch(['rxjs', 'tslib', '@finteam/http-client'], {
      singleton: true,
      strictVersion: true,
    }),

  skip: ['rxjs/ajax', 'rxjs/fetch', 'rxjs/testing', 'rxjs/webSocket'],

  features: {
    denseChunking: true,
    denseExternals: true,
    strictImports: false,
  },
});
