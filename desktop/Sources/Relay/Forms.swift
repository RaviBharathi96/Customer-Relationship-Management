import SwiftUI

struct WorkspaceForm: View {
    let model: RelayModel
    @Environment(\.dismiss) private var dismiss
    @State private var name = ""
    @State private var demo = false

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("New Workspace").font(.title2.bold())
            TextField("Workspace name", text: $name)
            Toggle("Load fictional sample data", isOn: $demo)
            if let error = model.error { Text(error).foregroundStyle(.red) }
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Create") {
                    Task { if await model.createWorkspace(name, demo: demo) { dismiss() } }
                }.buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction)
                    .disabled(name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }.disabled(model.busy).padding(24).frame(width: 440)
    }
}

struct EntryForm: View {
    let model: RelayModel
    let section: SectionKind
    @Environment(\.dismiss) private var dismiss
    @State private var company = ""
    @State private var name = ""
    @State private var extra = ""
    @State private var detail = ""
    @State private var choice = ""

    private var needsCustomer: Bool { section != .companies && section != .contacts }
    private var customers: [Record] { model.data?.companies ?? [] }
    private var ready: Bool {
        !name.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty && (!needsCustomer || !company.isEmpty)
            && (section != .contacts || !extra.isEmpty)
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Add \(section.singular)").font(.title2.bold())
            Form {
                if section != .companies {
                    Picker("Customer", selection: $company) {
                        if !needsCustomer || customers.isEmpty { Text("None").tag("") }
                        ForEach(customers) { Text($0.headline).tag($0.id) }
                    }
                    if needsCustomer && customers.isEmpty { Text("Add a customer first.").foregroundStyle(.secondary) }
                }
                fields
            }
            if let error = model.error { Text(error).foregroundStyle(.red) }
            HStack {
                Spacer()
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Button("Save", action: save).buttonStyle(.borderedProminent).keyboardShortcut(.defaultAction)
                    .disabled(!ready)
            }
        }
        .onAppear {
            if needsCustomer { company = customers.first?.id ?? "" }
            switch section {
            case .companies, .deals: choice = "Lead"
            case .timeline: choice = "Note"
            default: break
            }
        }
        .disabled(model.busy).padding(24).frame(width: 480)
    }

    @ViewBuilder private var fields: some View {
        switch section {
        case .companies:
            TextField("Name", text: $name)
            TextField("Industry", text: $extra)
            TextField("Website", text: $detail)
            choices("Status", ["Lead", "Active customer", "Inactive", "Former customer"])
        case .contacts:
            TextField("Name", text: $name)
            TextField("Email", text: $extra)
            TextField("Job title", text: $detail)
        case .timeline:
            choices("Type", ["Note", "Meeting", "Email"])
            TextEditor(text: $name).font(.body).frame(minHeight: 100)
                .border(.quaternary).accessibilityLabel("Activity notes")
        case .commitments:
            TextField("Description", text: $name)
            TextField("Due (YYYY-MM-DD, optional)", text: $extra)
        case .deals:
            TextField("Title", text: $name)
            TextField("Value (optional)", text: $extra)
            choices("Stage", pipelineStages)
        case .goals:
            TextField("Title", text: $name)
        default: EmptyView()
        }
    }

    private func choices(_ label: String, _ values: [String]) -> some View {
        Picker(label, selection: $choice) {
            ForEach(values, id: \.self) { Text($0).tag($0) }
        }
    }

    private func save() {
        guard let key = section.key else { return }
        let input: [String: Any]
        switch section {
        case .companies: input = ["name": name, "industry": extra, "website": detail, "status": choice]
        case .contacts: input = ["name": name, "email": extra.trimmingCharacters(in: .whitespacesAndNewlines), "title": detail, "companyId": nullable(company)]
        case .timeline: input = ["companyId": company, "type": choice, "content": name]
        case .commitments: input = ["companyId": company, "description": name, "due": nullable(extra)]
        case .deals: input = ["companyId": company, "title": name, "stage": choice, "value": nullable(extra)]
        case .goals: input = ["companyId": company, "title": name]
        default: return
        }
        Task { if await model.mutate("create", ["kind": key, "input": input]) { dismiss() } }
    }
}

struct ReviewForm: View {
    let model: RelayModel
    let record: Record
    @Environment(\.dismiss) private var dismiss
    @State private var description = ""
    @State private var due = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Review Suggested Commitment").font(.title2.bold())
            Text("This suggestion was generated by mock analysis. Review it before creating a commitment.")
                .foregroundStyle(.secondary)
            if let source = model.data?.timeline.first(where: { $0.id == record.sourceId })?.content {
                GroupBox("Source activity") {
                    ScrollView { Text(source).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading) }
                        .frame(maxHeight: 100)
                }
            }
            TextField("Commitment description", text: $description)
            TextField("Due (YYYY-MM-DD, optional)", text: $due)
            if let error = model.error { Text(error).foregroundStyle(.red) }
            HStack {
                Button("Cancel") { dismiss() }.keyboardShortcut(.cancelAction)
                Spacer()
                Button("Reject", role: .destructive) { save(approve: false) }
                Button("Approve") { save(approve: true) }.buttonStyle(.borderedProminent)
                    .disabled(description.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }.onAppear { description = record.description ?? "" }
            .disabled(model.busy).padding(24).frame(width: 500)
    }

    private func save(approve: Bool) {
        var fields: [String: Any] = ["id": record.id, "decision": approve ? "approve" : "reject"]
        if approve { fields["description"] = description; fields["due"] = nullable(due) }
        Task { if await model.mutate("review", fields) { dismiss() } }
    }
}

private func nullable(_ text: String) -> Any {
    let trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
    if trimmed.isEmpty { return NSNull() }
    return trimmed
}
