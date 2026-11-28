/**
 * `require` è fornito da Metro (React Native / Expo web) a runtime.
 * Dichiarato qui per TypeScript (types: [] in tsconfig non include @types/node).
 * Usato solo per il require dinamico opzionale di 'expo-network' in sync.ts.
 */
declare function require(moduleName: string): any;
