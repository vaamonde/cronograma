// Aplica o tema salvo antes de a página desenhar (evita o "flash" claro no modo escuro)
(function () {
  try {
    var t = window.localStorage.getItem('tema') || 'claro';
    var h = new Date().getHours();
    var escuro = t === 'escuro' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches) || (t === 'horario' && (h >= 18 || h < 6));
    document.documentElement.setAttribute('data-bs-theme', escuro ? 'dark' : 'light');
  } catch (e) { /* sem armazenamento: fica no claro */ }
}());
