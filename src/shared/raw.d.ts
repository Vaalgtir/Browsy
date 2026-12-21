// Import d'un fichier texte tel quel (Vite) : CHANGELOG.md embarqué dans l'app.
declare module '*?raw' {
  const content: string
  export default content
}
