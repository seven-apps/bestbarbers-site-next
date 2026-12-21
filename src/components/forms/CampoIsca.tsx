import { CAMPO_ISCA } from "@/lib/anti-robo";

/**
 * Campo-isca (21/Dez/26, src/lib/anti-robo.ts): fora da tela, fora do Tab e escondido do leitor de tela, então gente
 * não preenche; robô que preenche todo campo do formulário preenche. O `useLeadForm` procura qualquer campo com este
 * `name` na página no envio e, se algum veio preenchido, descarta o lead em silêncio.
 *
 * Mora dentro do `AvisoPrivacidade`, que já está dentro do <form> de todas as portas: assim a isca chega a todas sem
 * tocar formulário por formulário.
 */
export function CampoIsca() {
  return (
    <span
      aria-hidden="true"
      style={{ position: "absolute", left: "-10000px", top: "auto", width: 1, height: 1, overflow: "hidden" }}
    >
      <label>
        Não preencha este campo
        <input type="text" name={CAMPO_ISCA} tabIndex={-1} autoComplete="off" defaultValue="" />
      </label>
    </span>
  );
}
