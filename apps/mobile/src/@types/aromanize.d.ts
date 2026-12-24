declare module "aromanize" {
  export function romanize(text: string): string;
  const aromanize: { romanize: (text: string) => string };
  export default aromanize;
}
