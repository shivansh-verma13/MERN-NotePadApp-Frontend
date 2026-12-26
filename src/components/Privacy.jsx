import { Link } from "react-router-dom";
import PlainPage from "./PlainPage";

// Every sentence here describes what the code does today. Change it when the code changes.
export default function Privacy() {
  return <PlainPage title="Privacy">
      <p>What Notes keeps, what it sends, and how to stop it.</p>

      <h2>What is stored</h2>
      <ul>
        <li>Your name, username and password. The password is kept only in a scrambled form that the app checks against.</li>
        <li>Your notes: titles, text and formatting, and which loose ends you have ticked.</li>
        <li>If you set them up, what is needed to recover your account: a scrambled copy of your recovery code, or your recovery email address. Recovery emails go out through an email delivery service.</li>
        <li>Your Margin choices and when you made them, and a daily count of how much you used it.</li>
        <li>Short-lived records that stop repeated guessing, double saves and reuse of a signed-out session.</li>
        <li>In this browser: a cookie that keeps you signed in for up to seven days, a few settings, such as whether you have seen the tutorial, and, if you use Margin’s voice, the sound of a few fixed lines it says to everyone.</li>
        <li>If you send a message from the Contact us page: the message and any reply details you add. They are read by the person who runs Notes and deleted after 90 days, or sooner.</li>
      </ul>
      <p>The app and its database run on services provided by other companies.</p>

      <h2>What is sent for processing</h2>
      <p>Margin features are off until you turn them on. When one is on, this is sent to an outside processing service:</p>
      <ul>
        <li><strong>Ask my notebook:</strong> your question, and your previous one for a follow-up, with the lines from your notes that match and the titles of those notes.</li>
        <li><strong>Better dictation:</strong> the recording of your voice while you speak a note. Notes does not save it. It keeps a count of how much you used it.</li>
        <li><strong>Tidy what you say:</strong> the words you spoke, as text.</li>
        <li><strong>Read photos of handwriting:</strong> the photo. It is made smaller first, which also leaves out its location and camera details. Notes does not save the photo.</li>
        <li><strong>Margin’s voice</strong> (a separate switch, off until you turn it on): the words of an answer, which come from your notes, and the titles of those notes, to be turned into speech by an outside voice service. It is told not to use them to improve its models. Notes keeps a count of the characters spoken, not the words or the sound.</li>
      </ul>
      <p>If you are offered a PDF summary, or ask Margin about passages you chose, your question and those passages are sent only when you press Send.</p>
      <p>A PDF you open stays on your device. Notes saves only the text you add.</p>

      <h2>Speaking to Notes</h2>
      <p>Your browser turns speech into text, and may use an online service to do it. This happens even before Margin tidies anything. If you would rather it did not, type instead.</p>
      <p>When you ask a question out loud, Notes may also listen to the last few seconds of sound to tell whether you have finished. This happens on your device. That sound is not sent or saved.</p>
      <p>With Better dictation on, Notes also records you, only while you speak a note, and sends the recording to be written out as described above. On phones, the recording is all that is used. If it can’t be written out, your browser’s words are used where there are any.</p>
      <p>Answers read aloud use a voice on your device. If you turn on Natural voice, the answer’s text is sent to your browser’s online voice service to be read out. If you turn on Margin’s voice, it is sent to the outside voice service described above, and your browser’s voice is used whenever that one can’t be.</p>

      <h2>The browser check</h2>
      <p>Creating an account, or signing in after several wrong tries, may show a check that you are a person. It is run by an outside service, which receives details about your browser and network address.</p>

      <h2>Turning things off</h2>
      <p>When Margin is available to you, open the account menu and choose <strong>Margin and privacy</strong>. Switch off any feature, or choose <strong>Turn everything off</strong>.</p>

      <h2>Deleting notes and your account</h2>
      <p>You can delete any note from its menu. To delete your account and every note in it, open the account menu, choose <strong>Delete account</strong> and enter your password. This can’t be undone. For questions about your data, use <Link to="/contact">Contact us</Link>.</p>
  </PlainPage>;
}
