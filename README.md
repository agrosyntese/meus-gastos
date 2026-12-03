# Meus gastos (celular)

App instalável (PWA) para ver e lançar gastos no celular.

- Os dados ficam em `dados.dat`, cifrados (PBKDF2-SHA256 + AES-GCM). Só abrem com a senha.
- O que você lança ou marca como pago no celular fica guardado no aparelho e vai para o artefato "Meus gastos" no Claude pelo botão "Enviar ao artefato".
- A tela é a mesma do artefato; `pwa.js` faz o papel do banco de dados.
