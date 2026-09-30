-- Login único da família: cada acesso cria um convidado anônimo; o nome é pedido no primeiro upload.
-- Usuários existentes já têm nome, então ficam confirmados.
ALTER TABLE users ADD COLUMN name_confirmed boolean NOT NULL DEFAULT true;
