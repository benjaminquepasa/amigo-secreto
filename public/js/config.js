// Configuración de Supabase.
//
// Estos dos valores son PÚBLICOS por diseño: cualquiera que abra la página
// puede verlos. Es seguro porque las tablas no se pueden leer directamente;
// solo se puede llamar a las 6 funciones definidas en
// supabase/migrations/*.sql, que validan el token de cada persona.
//
// Los encuentras en Supabase → Project Settings → API Keys.
window.AMIGO_CONFIG = {
  SUPABASE_URL: 'https://crhprfmwbfattbxfufxi.supabase.co',
  SUPABASE_KEY: 'sb_publishable_oaHFj6UWJNLga0UbrEeNhQ_r_10ZR9A',
};
