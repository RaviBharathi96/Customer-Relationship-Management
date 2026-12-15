import SwiftUI

let pipelineStages = ["Lead", "Qualified", "Proposal", "Negotiation", "Won", "Lost"]

private enum Panel: Identifiable {
    case workspace, add(SectionKind), company(Record), review(Record)
    var id: String {
        switch self {
        case .workspace: "workspace"
        case .add(let section): "add-\(section.id)"
        case .company(let record): "company-\(record.id)"
        case .review(let record): "review-\(record.id)"
        }
    }
}

struct DesktopView: View {
    let model: RelayModel
    let profile: Profile
    @State private var section: SectionKind? = .today
    @State private var search = ""
    @State private var panel: Panel?

    private var current: SectionKind { section ?? .today }

    var body: some View {
        NavigationSplitView {
            List(selection: $section) {
                Section("Workspace") {
                    if !profile.workspaces.isEmpty {
                        Picker("Workspace", selection: Binding(get: { model.workspaceID ?? "" }, set: { id in
                            search = ""
                            Task { await model.select(id) }
                        })) {
                            ForEach(profile.workspaces) { Text($0.name).tag($0.id) }
                        }
                        .labelsHidden().accessibilityLabel("Workspace")
                    }
                    Button { present(.workspace) } label: { Label("New Workspace", systemImage: "plus") }
                        .buttonStyle(.borderless)
                }
                Section("CRM") {
                    ForEach(SectionKind.allCases) { item in
                        Label(item.rawValue, systemImage: item.icon).tag(item)
                    }
                }
            }
            .listStyle(.sidebar)
            .navigationSplitViewColumnWidth(min: 185, ideal: 215)
            .safeAreaInset(edge: .bottom) {
                HStack {
                    Label(profile.name, systemImage: "person.crop.circle").lineLimit(1)
                    Spacer()
                    Button { Task { await model.signOut() } } label: { Image(systemName: "rectangle.portrait.and.arrow.right") }
                        .help("Sign out").accessibilityLabel("Sign out")
                }.padding(12)
            }
            .disabled(model.busy)
        } detail: {
            VStack(alignment: .leading, spacing: 0) {
                if let error = model.error {
                    Label(error, systemImage: "exclamationmark.circle").foregroundStyle(.red).padding(12)
                }
                if let data = model.data { content(data) }
                else if model.busy { ProgressView("Loading workspace…").frame(maxWidth: .infinity, maxHeight: .infinity) }
                else if profile.workspaces.isEmpty {
                    ContentUnavailableView {
                        Label("Create a workspace", systemImage: "building.2")
                    } description: {
                        Text("Keep customer relationships, activities, and commitments together.")
                    } actions: {
                        Button("New Workspace") { present(.workspace) }.buttonStyle(.borderedProminent)
                    }
                } else {
                    ContentUnavailableView {
                        Label("Workspace unavailable", systemImage: "building.2")
                    } actions: {
                        Button("Reload") { Task { await model.refresh() } }
                    }
                }
            }
            .navigationTitle(current.rawValue)
            .searchable(text: $search, placement: .toolbar, prompt: "Search \(current.rawValue)")
            .toolbar {
                if model.busy { ProgressView().controlSize(.small) }
                Button { Task { await model.refresh() } } label: { Label("Reload", systemImage: "arrow.clockwise") }
                    .keyboardShortcut("r").disabled(model.busy)
                if model.canWrite, current.key != nil {
                    Button { present(.add(current)) } label: { Label("Add \(current.singular)", systemImage: "plus") }
                        .keyboardShortcut("n").disabled(model.busy)
                }
            }
        }
        .onChange(of: section) { search = "" }
        .sheet(item: $panel) { item in
            switch item {
            case .workspace: WorkspaceForm(model: model)
            case .add(let section): EntryForm(model: model, section: section)
            case .company(let company): CompanyPanel(company: company, data: model.data)
            case .review(let record): ReviewForm(model: model, record: record)
            }
        }
    }

    private func present(_ item: Panel) {
        model.error = nil
        panel = item
    }

    private func companyName(_ id: String?, in data: WorkspaceData) -> String? {
        data.companies.first(where: { $0.id == id })?.name
    }

    private func matches(_ record: Record, data: WorkspaceData) -> Bool {
        let query = search.trimmingCharacters(in: .whitespacesAndNewlines)
        return query.isEmpty || [record.headline, companyName(record.companyId, in: data), record.industry, record.email, record.content, record.stage, record.status]
            .compactMap { $0 }.contains { $0.localizedStandardContains(query) }
    }

    private func content(_ data: WorkspaceData) -> some View {
        let records = data[current].filter { matches($0, data: data) }
        return ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                HStack(alignment: .firstTextBaseline) {
                    Text(current.rawValue).font(.largeTitle.bold())
                    Spacer()
                    if !model.canWrite { Label("Read only", systemImage: "lock").foregroundStyle(.secondary) }
                }
                if current == .today {
                    HStack(spacing: 14) {
                        metric(.companies, count: data.companies.count)
                        metric(.commitments, count: data[.today].count, title: "Open commitments")
                        metric(.suggestions, count: data[.suggestions].count, title: "Pending reviews")
                    }
                    Text("Open commitments").font(.title2.bold())
                }
                if records.isEmpty {
                    ContentUnavailableView(search.isEmpty ? "Nothing here yet" : "No matching records", systemImage: current.icon)
                } else {
                    LazyVStack(spacing: 8) {
                        ForEach(records) { record in row(record, data: data) }
                    }
                }
            }.padding(24)
        }
    }

    private func metric(_ item: SectionKind, count: Int, title: String? = nil) -> some View {
        Button {
            section = item
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                Label(title ?? item.rawValue, systemImage: item.icon).foregroundStyle(.secondary)
                Text(count, format: .number).font(.title.bold())
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(14).background(.quaternary.opacity(0.5), in: RoundedRectangle(cornerRadius: 12))
        }.buttonStyle(.plain)
    }

    private func row(_ record: Record, data: WorkspaceData) -> some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: current.icon).foregroundStyle(Color.accentColor).frame(width: 22)
            VStack(alignment: .leading, spacing: 5) {
                if current == .companies {
                    Button(record.headline) { present(.company(record)) }.buttonStyle(.link).font(.headline)
                } else { Text(record.headline).font(.headline).textSelection(.enabled) }
                let details = [companyName(record.companyId, in: data), record.industry, record.email,
                               record.stage, record.value, record.status?.capitalized,
                               record.due.map { "Due \($0.prefix(10))" }, record.author, record.date.map { String($0.prefix(10)) }]
                    .compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: "  ·  ")
                if !details.isEmpty { Text(details).foregroundStyle(.secondary) }
                if let activity = record.content { Text(activity).textSelection(.enabled) }
            }
            Spacer(minLength: 8)
            if model.canWrite { rowAction(record, data: data).disabled(model.busy) }
        }
        .padding(12)
        .background(.quaternary.opacity(0.4), in: RoundedRectangle(cornerRadius: 8))
    }

    @ViewBuilder private func rowAction(_ record: Record, data: WorkspaceData) -> some View {
        switch current {
        case .today, .commitments:
            if record.status != "canceled" {
                Button(record.status == "open" ? "Complete" : "Reopen") {
                    Task { _ = await model.mutate("complete", ["id": record.id]) }
                }
            }
        case .deals:
            Menu("Move Stage") {
                ForEach(pipelineStages.filter { $0 != record.stage }, id: \.self) { stage in
                    Button(stage) { Task { _ = await model.mutate("move", ["id": record.id, "stage": stage]) } }
                }
            }.fixedSize()
        case .timeline:
            if data.aiEnabled && record.analyzed != true {
                Button("Analyze (Mock)") { Task { _ = await model.mutate("analyze", ["id": record.id]) } }
            } else if record.analyzed == true {
                Text("Analyzed").foregroundStyle(.secondary)
            }
        case .suggestions:
            Button("Review") { present(.review(record)) }
        default: EmptyView()
        }
    }
}

private struct CompanyPanel: View {
    let company: Record
    let data: WorkspaceData?
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text(company.headline).font(.title.bold())
            if let industry = company.industry, !industry.isEmpty { Text(industry).foregroundStyle(.secondary) }
            if let website = company.website, !website.isEmpty { Text(website).textSelection(.enabled) }
            List {
                ForEach([SectionKind.contacts, .timeline, .commitments, .deals, .goals]) { section in
                    let related = data?[section].filter { $0.companyId == company.id } ?? []
                    Section(section.rawValue) {
                        if related.isEmpty { Text("No linked records").foregroundStyle(.secondary) }
                        ForEach(related) { record in
                            VStack(alignment: .leading) {
                                Text(record.headline)
                                if let detail = record.content ?? record.email ?? record.stage ?? record.status { Text(detail).foregroundStyle(.secondary) }
                            }.textSelection(.enabled)
                        }
                    }
                }
            }
            HStack { Spacer(); Button("Done") { dismiss() }.keyboardShortcut(.defaultAction) }
        }.padding(20).frame(width: 540, height: 420)
    }
}
