import { Copy, Mail, MessageCircle } from "../../constants/icons";
import { Button, useToast } from "../ui";
import { copyText } from "../../utils/clipboard";
import { shareLinks } from "../../utils/shareMessages";

// Email, WhatsApp and Copy for one message. Each opens a draft (or copies the
// text) and the user presses Send: nothing leaves BIM Nexus on its own.
// With recipientRequired, a missing email or phone disables that button and
// its tooltip says why (missingEmail / missingPhone); without it the draft
// opens with no recipient and the user picks one.
export function ShareActions({
  subject,
  body,
  email = "",
  phone = "",
  recipientRequired = false,
  missingEmail = "No email on file.",
  missingPhone = "No phone number on file.",
  copyLabel = "Text copied."
}) {
  const { showSuccess, showError } = useToast();
  const links = shareLinks({ email, phone, subject, body });
  const emailOff = recipientRequired && !links.hasEmail;
  const phoneOff = recipientRequired && !links.hasPhone;

  async function copy(message) {
    try {
      await copyText(body);
      showSuccess(message);
    } catch {
      showError("Could not copy. Select the text and copy it by hand.");
    }
  }

  // A cut-down link still opens; the whole text goes to the clipboard.
  const onLongOpen = (truncated) => (truncated ? () => copy("The text is long: the full text is copied, paste it into the message.") : undefined);

  function disabledButton(Icon, label, reason) {
    return (
      <span title={reason} className="inline-flex">
        <Button type="button" variant="outline" disabled aria-label={`${label}: ${reason}`}>
          <Icon className="h-4 w-4" aria-hidden="true" />
          {label}
        </Button>
      </span>
    );
  }

  return (
    <div className="flex flex-wrap gap-2">
      {emailOff ? (
        disabledButton(Mail, "Email", missingEmail)
      ) : (
        <Button as="a" href={links.mailto} variant="outline" onClick={onLongOpen(links.mailTruncated)}>
          <Mail className="h-4 w-4" aria-hidden="true" />
          Email
        </Button>
      )}
      {phoneOff ? (
        disabledButton(MessageCircle, "WhatsApp", missingPhone)
      ) : (
        <Button
          as="a"
          href={links.whatsapp}
          target="_blank"
          rel="noopener noreferrer"
          variant="outline"
          onClick={onLongOpen(links.whatsappTruncated)}
        >
          <MessageCircle className="h-4 w-4" aria-hidden="true" />
          WhatsApp
        </Button>
      )}
      <Button type="button" variant="outline" onClick={() => copy(copyLabel)}>
        <Copy className="h-4 w-4" aria-hidden="true" />
        Copy
      </Button>
    </div>
  );
}
