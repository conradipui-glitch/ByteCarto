// ByteCarto P1.4 -- local NTFS metadata-only collector (Windows PowerShell 5.1 / C# 5).
// No file-data read access, shell evaluation, mutation, backup privilege or reparse traversal.
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Microsoft.Win32.SafeHandles;

public sealed class ByteCartoWindowsMetadata {
    const uint ReadAttributes=0x80, ListDirectory=1, Synchronize=0x100000;
    const uint ShareAll=7, OpenExisting=3, BackupSemantics=0x02000000, OpenReparse=0x00200000, WinNoRecall=0x00100000;
    const uint NtOpen=1, NtSync=0x20, NtNoRecall=0x00400000;
    const uint ObjCaseInsensitive=0x40, ObjDontReparse=0x1000;
    const uint DirectoryAttr=0x10, Reparse=0x400, Offline=0x1000, RecallOpen=0x40000, RecallData=0x400000, Device=0x40, Virtual=0x10000;
    const uint GuardMask=Reparse|Offline|RecallOpen|RecallData|Device|Virtual;
    const uint Sparse=0x200, Compressed=0x800;
    const long MaxSafe=9007199254740991L, Epoch=116444736000000000L;
    const int BufferSize=65536;

    [StructLayout(LayoutKind.Sequential)] struct UnicodeString { public ushort Length, MaximumLength; public IntPtr Buffer; }
    [StructLayout(LayoutKind.Sequential)] struct ObjectAttributes { public int Length; public IntPtr RootDirectory, ObjectName; public uint Attributes; public IntPtr SecurityDescriptor, SecurityQualityOfService; }
    [StructLayout(LayoutKind.Sequential)] struct IoStatusBlock { public IntPtr Status; public UIntPtr Information; }
    [DllImport("ntdll.dll")] static extern int NtCreateFile(out SafeFileHandle handle,uint access,ref ObjectAttributes oa,out IoStatusBlock ios,IntPtr allocation,uint attr,uint share,uint disposition,uint options,IntPtr ea,uint eaLength);
    [DllImport("ntdll.dll")] static extern uint RtlNtStatusToDosError(int status);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern SafeFileHandle CreateFileW(string path,uint access,uint share,IntPtr sa,uint disposition,uint flags,IntPtr template);
    [DllImport("kernel32.dll",SetLastError=true)] static extern bool GetFileInformationByHandleEx(SafeFileHandle h,int cls,IntPtr data,uint size);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode)] static extern uint GetDriveTypeW(string root);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool GetVolumeNameForVolumeMountPointW(string root,StringBuilder name,uint size);
    [DllImport("kernel32.dll",CharSet=CharSet.Unicode,SetLastError=true)] static extern bool GetVolumeInformationByHandleW(SafeFileHandle h,StringBuilder name,uint nameSize,out uint serial,out uint maxComponent,out uint flags,StringBuilder fs,uint fsSize);

    sealed class GuardException : Exception { public readonly string Reason; public GuardException(string reason):base(reason){Reason=reason;} }
    sealed class Meta {
        internal uint Attr,Links; internal long Created,Written,Changed,Size,Allocation;
        internal string Volume,Id;
        internal bool IsDirectory {get{return (Attr&DirectoryAttr)!=0;}}
        internal string Identity {get{return Volume+":"+Id+":"+Created.ToString(CultureInfo.InvariantCulture);}}
    }
    sealed class Entry {internal string Name,Id;internal uint Attr;}
    readonly Dictionary<string,int> issues=new Dictionary<string,int>(StringComparer.Ordinal);
    readonly int maxEntries,maxDepth; int count,skippedLinks; long totalBytes,totalAllocated; bool limitHit;
    volatile bool cancelled; long started; string rootId;
    ByteCartoWindowsMetadata(int entries,int depth){maxEntries=entries;maxDepth=depth;}
    static string Enc(string s){byte[] b=new byte[s.Length*2];Buffer.BlockCopy(s.ToCharArray(),0,b,0,b.Length);return Convert.ToBase64String(b);}
    static string N(long n){return n.ToString(CultureInfo.InvariantCulture);}
    static long Now(){return (DateTime.UtcNow.Ticks-new DateTime(1970,1,1).Ticks)/10000;}
    static long Ms(long ft){return ft<=Epoch?0:(ft-Epoch)/10000;}
    static bool Guarded(uint attr){return (attr&GuardMask)!=0;}
    static string GuardReason(uint attr){return (attr&(Offline|RecallOpen|RecallData))!=0?"offline-or-recall":(attr&Reparse)!=0?"reparse":"unsupported-attribute";}
    static string HexId(IntPtr p,int offset){byte[] b=new byte[16];Marshal.Copy(IntPtr.Add(p,offset),b,0,b.Length);return BitConverter.ToString(b).Replace("-","").ToLowerInvariant();}
    static uint U32(IntPtr p,int offset){return unchecked((uint)Marshal.ReadInt32(p,offset));}
    static void Get(SafeFileHandle h,int cls,IntPtr p,int bytes){
        if(!GetFileInformationByHandleEx(h,cls,p,(uint)bytes))throw new Win32Exception(Marshal.GetLastWin32Error());
    }
    static string NativeReason(Win32Exception e){
        switch(e.NativeErrorCode){case 5:return "access-denied";case 32:case 33:return "sharing-violation";case 2:case 3:return "disappeared";default:return "metadata-unavailable";}
    }
    static void CheckName(string name){
        if(String.IsNullOrEmpty(name)||name=="."||name==".."||name.Length>255)throw new GuardException("unsupported-name");
        for(int i=0;i<name.Length;i++){char c=name[i];if(c<32||c=='\\'||c=='/'||c==':')throw new GuardException("unsupported-name");}
    }
    static SafeFileHandle OpenRelative(SafeFileHandle parent,string name,bool listSameDirectory=false){
        if(listSameDirectory){if(name!="")throw new GuardException("unsupported-name");}
        else CheckName(name);
        IntPtr chars=Marshal.StringToHGlobalUni(name), usPtr=Marshal.AllocHGlobal(Marshal.SizeOf(typeof(UnicodeString)));
        try{
            UnicodeString us=new UnicodeString{Length=(ushort)(name.Length*2),MaximumLength=(ushort)(name.Length*2+2),Buffer=chars};
            Marshal.StructureToPtr(us,usPtr,false);
            ObjectAttributes oa=new ObjectAttributes{Length=Marshal.SizeOf(typeof(ObjectAttributes)),RootDirectory=parent.DangerousGetHandle(),ObjectName=usPtr,Attributes=ObjCaseInsensitive|ObjDontReparse};
            IoStatusBlock io; SafeFileHandle h;
            int status=NtCreateFile(out h,ReadAttributes|Synchronize|(listSameDirectory?ListDirectory:0),ref oa,out io,IntPtr.Zero,0,ShareAll,NtOpen,NtSync|OpenReparse|NtNoRecall,IntPtr.Zero,0);
            if(status<0||h==null||h.IsInvalid){if(h!=null)h.Dispose();if(unchecked((uint)status)==0xC000050B)throw new GuardException("reparse-race");throw new Win32Exception((int)RtlNtStatusToDosError(status));}
            return h;
        }finally{Marshal.FreeHGlobal(usPtr);Marshal.FreeHGlobal(chars);GC.KeepAlive(parent);}
    }
    // On the tested Windows build FILE_DIRECTORY_FILE combined with NO_RECALL
    // returns INVALID_PARAMETER. First obtain only attributes with a type-neutral
    // open, then request a list handle with an empty relative name on the checked
    // directory. This NTFS behavior is tested; no fallback to path-based traversal.
    static SafeFileHandle OpenForList(SafeFileHandle original,Meta expected){
        if(!expected.IsDirectory)throw new GuardException("not-local-directory");
        SafeFileHandle h=OpenRelative(original,"",true);
        if(h.IsInvalid){int err=Marshal.GetLastWin32Error();h.Dispose();throw new Win32Exception(err);}
        try{
            Meta actual=ReadMeta(h);
            if(!actual.IsDirectory||actual.Identity!=expected.Identity||actual.Changed!=expected.Changed||actual.Written!=expected.Written)
                throw new GuardException("changed-during-scan");
            SafeFileHandle result=h;h=null;return result;
        }finally{if(h!=null)h.Dispose();}
    }
    static Meta ReadMeta(SafeFileHandle h){
        IntPtr p=Marshal.AllocHGlobal(64);
        try{
            Get(h,9,p,8);uint attr=U32(p,0);
            if(Guarded(attr))throw new GuardException(GuardReason(attr));
            Get(h,0,p,40);
            Meta m=new Meta{Created=Marshal.ReadInt64(p,0),Written=Marshal.ReadInt64(p,16),Changed=Marshal.ReadInt64(p,24),Attr=U32(p,32)};
            if(Guarded(m.Attr))throw new GuardException(GuardReason(m.Attr));
            if(m.Attr!=attr)throw new GuardException("changed-during-scan");
            Get(h,18,p,24);
            m.Volume=unchecked((ulong)Marshal.ReadInt64(p,0)).ToString("x16",CultureInfo.InvariantCulture);m.Id=HexId(p,8);
            if(m.Id=="00000000000000000000000000000000")throw new GuardException("identity-unavailable");
            Get(h,1,p,24);
            m.Allocation=Marshal.ReadInt64(p,0);m.Size=Marshal.ReadInt64(p,8);m.Links=U32(p,16);
            if(Marshal.ReadByte(p,20)!=0||(Marshal.ReadByte(p,21)!=0)!=m.IsDirectory)throw new GuardException("changed-during-scan");
            if(m.IsDirectory){
                // SnapshotV1 currently uses a single insensitive collation. Refuse mixed case mode.
                Get(h,23,p,4);
                if(U32(p,0)!=0)throw new GuardException("case-sensitive-directory");
            } else {
                if((m.Attr&(Sparse|Compressed))!=0){Get(h,8,p,16);m.Allocation=Marshal.ReadInt64(p,0);}
                if(m.Size<0||m.Size>MaxSafe||m.Allocation<0||m.Allocation>MaxSafe||m.Links==0)throw new GuardException("metadata-out-of-range");
            }
            Get(h,0,p,40);
            if(m.Created!=Marshal.ReadInt64(p,0)||m.Written!=Marshal.ReadInt64(p,16)||m.Changed!=Marshal.ReadInt64(p,24)||m.Attr!=U32(p,32))throw new GuardException("changed-during-scan");
            return m;
        }finally{Marshal.FreeHGlobal(p);}
    }
    static void CheckDirectory(Meta m,string volume){
        if(!m.IsDirectory||m.Volume!=volume)throw new GuardException("not-local-directory");
    }
    static string[] RootParts(string root){
        if(root==null||root.Length<4||root.Length>32760||!((root[0]>='A'&&root[0]<='Z')||(root[0]>='a'&&root[0]<='z'))||root[1]!=':'||root[2]!='\\')throw new GuardException("invalid-scope");
        string[] names=root.Substring(3).Split('\\');
        if(names.Length>128)throw new GuardException("invalid-scope");
        foreach(string name in names){CheckName(name);if(name.EndsWith(".")||name.EndsWith(" ")||name.IndexOfAny(new char[]{'*','?','"','<','>','|'})>=0)throw new GuardException("invalid-scope");}
        return names;
    }
    static SafeFileHandle OpenRoot(string root,out Meta meta){
        string[] parts=RootParts(root);string drive=root.Substring(0,3);
        if(GetDriveTypeW(drive)!=3)throw new GuardException("unsupported-volume");
        StringBuilder volumePath=new StringBuilder(128);
        if(!GetVolumeNameForVolumeMountPointW(drive,volumePath,(uint)volumePath.Capacity))throw new GuardException("unsupported-volume");
        // Resolve through mount-manager volume GUID, not SUBST/UNC or a user-supplied device namespace.
        SafeFileHandle h=CreateFileW(volumePath.ToString(),ReadAttributes|Synchronize,ShareAll,IntPtr.Zero,OpenExisting,BackupSemantics|OpenReparse|WinNoRecall,IntPtr.Zero);
        if(h.IsInvalid){int err=Marshal.GetLastWin32Error();h.Dispose();throw new Win32Exception(err);}
        try{
            StringBuilder fs=new StringBuilder(32);uint serial,max,flags;
            if(!GetVolumeInformationByHandleW(h,null,0,out serial,out max,out flags,fs,(uint)fs.Capacity)||fs.ToString()!="NTFS")throw new GuardException("unsupported-volume");
            Meta v=ReadMeta(h);CheckDirectory(v,v.Volume);
            for(int i=0;i<parts.Length;i++){
                SafeFileHandle next=OpenRelative(h,parts[i]);
                try{Meta m=ReadMeta(next);CheckDirectory(m,v.Volume);}
                catch{next.Dispose();throw;}
                h.Dispose();h=next;
            }
            meta=ReadMeta(h);CheckDirectory(meta,v.Volume);
            return OpenForList(h,meta);
        }finally{if(h!=null)h.Dispose();}
    }
    // FILE_ID_EXTD_DIR_INFO layout: fixed prefix 88 bytes, followed by UTF-16 name.
    // The kernel fills records; check offset and length before every managed copy.
    static IEnumerable<Entry> Entries(SafeFileHandle dir){
        IntPtr p=Marshal.AllocHGlobal(BufferSize);
        try{
            bool first=true;
            while(true){
                if(!GetFileInformationByHandleEx(dir,first?20:19,p,BufferSize)){
                    int err=Marshal.GetLastWin32Error();if(err==18)yield break;throw new Win32Exception(err);
                }
                first=false;int off=0;
                while(true){
                    if(off<0||off>BufferSize-88)throw new GuardException("invalid-directory-record");
                    IntPtr q=IntPtr.Add(p,off);uint next=U32(q,0),len=U32(q,60);
                    long span=next==0?(long)(BufferSize-off):(long)next;
                    if(span<88||span>BufferSize-off||(next!=0&&next%8!=0)||len==0||len%2!=0||len>span-88)throw new GuardException("invalid-directory-record");
                    string name=Marshal.PtrToStringUni(IntPtr.Add(q,88),(int)len/2);
                    if(name!="."&&name!="..")yield return new Entry{Name=name,Id=HexId(q,72),Attr=U32(q,56)};
                    if(next==0)break;off+=(int)next;
                }
            }
        }finally{Marshal.FreeHGlobal(p);}
    }
    void Issue(string reason){int n;issues.TryGetValue(reason,out n);issues[reason]=n+1;}
    void Limit(string reason){limitHit=true;Issue(reason);}
    bool CanAdd(){if(cancelled)return false;if(count>=maxEntries){if(!issues.ContainsKey("entry-limit"))Limit("entry-limit");return false;}return true;}
    int Emit(int parent,int kind,string name,Meta m){
        long size=kind==1?m.Size:0,allocation=kind==1?m.Allocation:0;
        if(size>MaxSafe-totalBytes||allocation>MaxSafe-totalAllocated)throw new GuardException("totals-out-of-range");
        totalBytes+=size;totalAllocated+=allocation;
        int idx=count++;
        if(kind==2)skippedLinks++;
        Console.WriteLine("R\t"+N(parent)+"\t"+N(kind)+"\t"+Enc(name)+"\t"+N(size)+"\t"+N(m==null?0:Ms(m.Written))+"\t"+(m==null?"-":m.Identity)+"\t"+(kind==1?N(m.Links):"-")+"\t"+(kind==1?N(allocation):"-"));
        return idx;
    }
    void Walk(SafeFileHandle dir,Meta before,int parent,int depth,string volume){
        if(cancelled)return;
        try{
            Meta initial=ReadMeta(dir);
            if(initial.Identity!=before.Identity||initial.Changed!=before.Changed||initial.Written!=before.Written){Issue("changed-during-scan");return;}
            foreach(Entry e in Entries(dir)){
                if(cancelled)break;
                if(depth>=maxDepth){if(!issues.ContainsKey("depth-limit"))Limit("depth-limit");break;}
                if(!CanAdd())break;
                try{CheckName(e.Name);}
                catch(GuardException ex){Issue(ex.Reason);continue;}
                if(Guarded(e.Attr)){
                    Issue(GuardReason(e.Attr));Emit(parent,(e.Attr&Reparse)!=0?2:3,e.Name,null);continue;
                }
                bool isDir=(e.Attr&DirectoryAttr)!=0;
                SafeFileHandle child=null;Meta m;
                try{
                    child=OpenRelative(dir,e.Name);m=ReadMeta(child);
                    if(m.Id!=e.Id||m.Volume!=volume||m.IsDirectory!=isDir)throw new GuardException("changed-during-scan");
                    if(isDir){SafeFileHandle list=OpenForList(child,m);child.Dispose();child=list;}
                }catch(GuardException ex){if(child!=null)child.Dispose();Issue(ex.Reason);Emit(parent,3,e.Name,null);continue;}
                catch(Win32Exception ex){if(child!=null)child.Dispose();Issue(NativeReason(ex));Emit(parent,3,e.Name,null);continue;}
                using(child){
                    int index=Emit(parent,isDir?0:1,e.Name,m);
                    if(isDir)Walk(child,m,index,depth+1,volume);
                }
            }
            Meta after=ReadMeta(dir);
            if(after.Identity!=before.Identity||after.Changed!=before.Changed||after.Written!=before.Written||after.Attr!=before.Attr)Issue("changed-during-scan");
        }catch(GuardException ex){Issue(ex.Reason);}
        catch(Win32Exception ex){Issue(NativeReason(ex));}
    }
    int Scan(string root){
        started=Now();
        try{
            Meta before;
            using(SafeFileHandle h=OpenRoot(root,out before)){
                rootId=before.Identity;
                Console.WriteLine("H\t"+rootId+"\t"+N(started));
                Emit(-1,0,"",before);
                Walk(h,before,0,0,before.Volume);
                if(!cancelled){
                    try{Meta check;using(SafeFileHandle again=OpenRoot(root,out check)){if(check.Identity!=rootId)Issue("root-changed");}}
                    catch(GuardException){Issue("root-changed");}catch(Win32Exception){Issue("root-changed");}
                }
            }
        }catch(GuardException ex){Console.WriteLine("E\t"+ex.Reason);return 2;}
        catch(Win32Exception ex){Console.WriteLine("E\t"+NativeReason(ex));return 2;}
        int total=0;foreach(KeyValuePair<string,int> pair in issues){total+=pair.Value;Console.WriteLine("I\t"+pair.Key+"\t"+N(pair.Value));}
        string status=cancelled?"cancelled":total>0||limitHit?"partial":"complete";
        Console.WriteLine("F\t"+status+"\t"+N(total)+"\t"+(limitHit?"1":"0")+"\t"+N(skippedLinks)+"\t"+N(Now())+"\t"+N(count));
        return 0;
    }
    public static int Run(string root,int entries,int depth){
        Console.OutputEncoding=new UTF8Encoding(false);
        if(entries<1||entries>250000||depth<1||depth>64){Console.WriteLine("E\tinvalid-limits");return 2;}
        ByteCartoWindowsMetadata scanner=new ByteCartoWindowsMetadata(entries,depth);
        Thread listener=new Thread(delegate(){try{if(Console.ReadLine()=="cancel")scanner.cancelled=true;}catch{}});
        listener.IsBackground=true;listener.Start();
        return scanner.Scan(root);
    }
}
