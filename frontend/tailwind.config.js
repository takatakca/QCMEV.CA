/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        brand: {
          50:  '#f0f4ff',
          100: '#e0e9ff',
          500: '#3b5bdb',
          600: '#3451c7',
          700: '#2c44b0',
          900: '#1a2d7a',
        },
        takatak: { // BRAND.md (takatakca/takatak): the public home page
          navy: '#060D1F',
          midnight: '#0B1B3D',
          electric: '#1F8BFF',
          blue: '#1565D8',
          cyan: '#29C3FF',
          white: '#F5F8FC',
          silver: '#B8C4D3',
        },
        rq: { // Revenu Québec brand blue
          500: '#005baa',
          600: '#004d91',
        },
      },
    },
  },
  plugins: [],
};
