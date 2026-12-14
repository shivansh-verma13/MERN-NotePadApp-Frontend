import "@testing-library/jest-dom/vitest";
import {render,screen,fireEvent,act,waitFor} from "@testing-library/react";
import {describe,expect,it,vi} from "vitest";
import MeetingExportConsent from "./MeetingExportConsent.jsx";
import {allowedMeetingOrigin,getMeetingExportRequest,postMeetingExport,safeMeetingNoteUrl} from "../helpers/meeting-export-consent.js";

const trusted="https://meet.example.test", notes="https://notes.example.test";
const proof="fictional-opaque-exports-test-proof";
const preview={ok:true,status:200,body:{notesAccount:"Fictional Notes Account",draft:{title:"Moon-sail recap",body:"The crew approved a fictional test.",sources:[]},expiresAt:"2028-01-01T00:00:00Z"}};
function fixture(){
  const browser=new EventTarget();
  browser.opener={postMessage:vi.fn()};
  browser.location={origin:notes};
  function message(origin=trusted,source=browser.opener,value=proof){
    const event=new Event("message");
    Object.assign(event,{origin,source,data:{type:"notes-export:request",proof:value}});
    act(()=>browser.dispatchEvent(event));
  }
  return {browser,message};
}
describe("Notes-owned meeting export pilot",()=>{
  it("requires exact origin and opener, previews once, and sends only a coarse success status after clicking confirm",async()=>{
    const {browser,message}=fixture();
    const api=vi.fn().mockResolvedValueOnce(preview).mockResolvedValueOnce({ok:true,status:200,body:{noteId:"id-a",url:"/notes?note=id-a"}});
    render(<MeetingExportConsent meetingOrigin={trusted} browser={browser} api={api}/>);
    expect(browser.opener.postMessage).toHaveBeenCalledWith({type:"notes-export:ready"},trusted);
    message("https://evil.example.test");
    message(trusted,{});
    expect(api).not.toHaveBeenCalled();
    message();
    message();
    expect(await screen.findByText("Fictional Notes Account")).toBeInTheDocument();
    expect(screen.getByText("The crew approved a fictional test.")).toBeInTheDocument();
    expect(api).toHaveBeenCalledTimes(1);
    expect(api).toHaveBeenCalledWith("preview",proof);
    fireEvent.click(screen.getByRole("button",{name:"Confirm save"}));
    expect(await screen.findByRole("link",{name:"Open saved note"})).toHaveAttribute("href","/notes?note=id-a");
    expect(api).toHaveBeenLastCalledWith("confirm",proof);
    expect(browser.opener.postMessage.mock.calls).toEqual([
      [{type:"notes-export:ready"},trusted],[{type:"notes-export:result",outcome:"saved"},trusted],
    ]);
  });
  it("declines without confirming, and will not let a direct visit preview",async()=>{
    const {browser,message}=fixture(), api=vi.fn().mockResolvedValueOnce(preview).mockResolvedValueOnce({ok:true,status:200,body:{declined:true}});
    render(<MeetingExportConsent meetingOrigin={trusted} browser={browser} api={api}/>);
    message();
    fireEvent.click(await screen.findByRole("button",{name:"Decline"}));
    expect(await screen.findByText("Nothing was saved.")).toBeInTheDocument();
    expect(api.mock.calls.map(c=>c[0])).toEqual(["preview","decline"]);
    expect(browser.opener.postMessage).toHaveBeenLastCalledWith({type:"notes-export:result",outcome:"declined"},trusted);
    render(<MeetingExportConsent meetingOrigin={trusted} browser={{opener:null}} api={api}/>);
    expect(screen.getByText("Open this window from VideoMeet to review an export.")).toBeInTheDocument();
  });
  it("shows Notes sign-in independently and reports expired without exporting draft data",async()=>{
    const {browser,message}=fixture(),api=vi.fn().mockResolvedValueOnce({ok:false,status:401}).mockResolvedValueOnce({ok:false,status:410});
    render(<MeetingExportConsent meetingOrigin={trusted} browser={browser} api={api}/>);
    message();
    fireEvent.click(await screen.findByRole("button",{name:"Check Notes sign-in again"}));
    await waitFor(()=>expect(browser.opener.postMessage).toHaveBeenLastCalledWith({type:"notes-export:result",outcome:"expired"},trusted));
    expect(screen.queryByRole("button",{name:"Confirm save"})).not.toBeInTheDocument();
  });
  it("restricts origin and final link and sends proof only in same-origin JSON",async()=>{
    expect(allowedMeetingOrigin(trusted)).toBe(trusted);
    expect(allowedMeetingOrigin(trusted+"/")).toBeNull();
    expect(allowedMeetingOrigin("*")).toBeNull();
    expect(getMeetingExportRequest({origin:trusted,source:{},data:{type:"notes-export:request",proof}},trusted,{})).toBeNull();
    expect(safeMeetingNoteUrl("https://evil.example.test/notes?note=1",notes)).toBeNull();
    expect(safeMeetingNoteUrl("/notes?note=one&note=two",notes)).toBeNull();
    const fetcher=vi.fn().mockResolvedValue({ok:true,status:200,json:async()=>({})});
    await postMeetingExport("confirm",proof,fetcher);
    expect(fetcher).toHaveBeenCalledWith("/notepad/notes-export/confirm",expect.objectContaining({
      method:"POST",credentials:"same-origin",cache:"no-store",
      headers:{"Content-Type":"application/json","X-Notes-Request":"1"},
      body:JSON.stringify({proof,consent:"save-this-recap"}),
    }));
  });
});
