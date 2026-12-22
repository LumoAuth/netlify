declare module "*.png" {
  const value: string;
  export default value;
}
declare module "*.css";
declare module "*?raw" {
  const text: string;
  export default text;
}
