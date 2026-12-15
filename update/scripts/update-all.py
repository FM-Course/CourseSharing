#!/usr/bin/env python3
"""
CourseSharing 课程资料一键更新脚本
使用 Rich 库提供美观的终端界面
"""

import os
import sys
import json
import subprocess
import shutil
from pathlib import Path
from dataclasses import dataclass
from enum import Enum, auto
from typing import Optional, List, Callable

from rich.console import Console
from rich.panel import Panel
from rich.text import Text
from rich.table import Table
from rich.progress import Progress, SpinnerColumn, TextColumn, BarColumn, TaskProgressColumn
from rich.prompt import Prompt, Confirm
from rich.syntax import Syntax
from rich.tree import Tree
from rich.layout import Layout
from rich import box

# 初始化 Rich Console
console = Console()


class Mode(Enum):
    """运行模式"""
    LOCAL = auto()
    FULL = auto()


@dataclass
class Config:
    """配置类"""
    project_root: Path
    mode: Mode = Mode.LOCAL
    commit_msg: str = "Update frontend information and manifest.json"
    skip_git: bool = False

    @property
    def manifest_path(self) -> Path:
        return self.project_root / "frontend" / "docs" / ".vitepress" / "public" / "manifest.json"

    @property
    def backup_path(self) -> Path:
        return self.project_root / "update" / "data" / "manifest.temp.backup.json"

    @property
    def update_dir(self) -> Path:
        return self.project_root / "update"

    @property
    def frontend_dir(self) -> Path:
        return self.project_root / "frontend"


class StepExecutor:
    """步骤执行器基类"""

    def __init__(self, config: Config, step_num: int, total_steps: int, title: str):
        self.config = config
        self.step_num = step_num
        self.total_steps = total_steps
        self.title = title

    def _show_header(self, description: str = ""):
        """显示步骤头部"""
        console.print()
        console.print("─" * 70, style="cyan")
        console.print(
            f"[bold yellow][步骤 {self.step_num}/{self.total_steps}][/bold yellow] {self.title}",
            style="bold"
        )
        console.print("─" * 70, style="cyan")
        if description:
            console.print(f"[blue]说明:[/blue] {description}")
        console.print()

    def _show_success(self, message: str):
        """显示成功信息"""
        console.print(f"[green]✓ {message}[/green]")

    def _show_error(self, message: str) -> bool:
        """显示错误信息并返回 False"""
        console.print(f"[red]✗ 错误: {message}[/red]")
        return False

    def _run_command(self, cmd: List[str], cwd: Optional[Path] = None, 
                     description: str = "") -> tuple[bool, str]:
        """运行命令并返回结果"""
        if description:
            console.print(f"[dim]{description}...[/dim]")

        try:
            result = subprocess.run(
                cmd,
                cwd=cwd or self.config.project_root,
                capture_output=True,
                text=True,
                check=True
            )
            return True, result.stdout
        except subprocess.CalledProcessError as e:
            return False, e.stderr

    def execute(self) -> bool:
        """执行步骤（子类必须实现）"""
        raise NotImplementedError


class UIHelper:
    """UI 辅助类"""

    @staticmethod
    def show_banner():
        """显示程序横幅"""
        banner = Panel.fit(
            Text("CourseSharing 课程资料一键更新脚本", style="bold cyan", justify="center"),
            border_style="cyan",
            padding=(1, 2)
        )
        console.print(banner)
        console.print()

    @staticmethod
    def show_important_notice():
        """显示重要提示"""
        notice = Panel(
            "[bold blue]重要提示[/bold blue]\n"
            "本脚本会先检测文件变化：\n"
            "  [cyan]→[/cyan] 如果 manifest.json 没有变化，将提前退出，不执行后续步骤\n"
            "  [cyan]→[/cyan] 只有检测到文件变化时，才会继续执行更新",
            border_style="blue"
        )
        console.print(notice)
        console.print()

    @staticmethod
    def create_mode_table() -> Table:
        """创建模式选择表格"""
        table = Table(
            show_header=False,
            box=box.ROUNDED,
            border_style="cyan",
            padding=(1, 2)
        )
        table.add_column("Key", style="green", width=4)
        table.add_column("Name", style="bold")
        table.add_column("Description", style="dim")

        table.add_row(
            "[1]",
            "本地调试模式",
            "扫描 → 生成本地 manifest → 上传本地 R2 → 不推送到 GitHub"
        )
        table.add_row(
            "[2]",
            "完整发布模式",
            "扫描 → 上传远程 R2 → 推送到 GitHub → 触发 Worker 刷新"
        )
        return table

    @staticmethod
    def create_plan_table(mode: Mode) -> Table:
        """创建执行计划表格"""
        table = Table(
            title="[bold blue]执行计划",
            box=box.ROUNDED,
            border_style="cyan"
        )
        table.add_column("步骤", style="yellow", width=6)
        table.add_column("操作", style="white")
        table.add_column("环境", style="green")

        if mode == Mode.LOCAL:
            steps = [
                ("0/6", "检测文件变化", "本地"),
                ("1/6", "扫描课程目录，生成 manifest.json", "本地"),
                ("2/6", "预打包一级文件夹", "本地"),
                ("3/6", "上传 manifest.json 到本地 R2", "本地 R2"),
                ("4/6", "增量上传课程文件到本地 R2", "本地 R2"),
                ("5/6", "上传预打包 ZIP 到本地 R2", "本地 R2"),
            ]
        else:
            steps = [
                ("0/5", "检测文件变化", "本地"),
                ("1/5", "扫描课程目录，生成 manifest.json", "本地"),
                ("2/5", "预打包一级文件夹", "本地"),
                ("3/5", "增量上传课程文件到 Cloudflare R2", "远程 R2"),
                ("4/5", "上传预打包 ZIP 到 Cloudflare R2", "远程 R2"),
                ("5/5", "提交前端项目到 GitHub", "远程"),
            ]

        for step, action, env in steps:
            env_style = "magenta" if "远程" in env or "GitHub" in env else "green"
            table.add_row(f"步骤 {step}", action, f"[{env_style}]{env}[/{env_style}]")

        return table


class ChangeDetector(StepExecutor):
    """步骤 0: 检测文件变化"""

    def __init__(self, config: Config, total_steps: int):
        super().__init__(config, 0, total_steps, "检测变化")

    def execute(self) -> int:
        """
        返回: 0=继续, 1=错误, 2=无变化退出
        """
        self._show_header("比较新旧 manifest 检测文件变化")

        # 备份当前 manifest
        if self.config.manifest_path.exists():
            shutil.copy2(self.config.manifest_path, self.config.backup_path)
            console.print("[blue]已备份当前 manifest.json[/blue]")

        # 运行扫描（仅生成 manifest）
        console.print("[blue]正在扫描文件以检测变化...[/blue]")
        success, output = self._run_command(
            ["npm", "run", "content:scan:manifest-only"],
            cwd=self.config.update_dir
        )

        if not success:
            return self._handle_error("扫描失败", output)

        # 比较 manifest
        console.print("[blue]比较 manifest 变化...[/blue]")
        return self._compare_manifests()

    def _compare_manifests(self) -> int:
        """比较新旧 manifest"""
        new_manifest_path = self.config.update_dir / "data" / "manifest.json"

        if not new_manifest_path.exists():
            console.print("[red]错误: 未能生成 manifest.json[/red]")
            return 1

        if not self.config.backup_path.exists():
            console.print("[yellow]未找到现有的 manifest.json，这是第一次运行[/yellow]")
            self._cleanup()
            return 0

        # 读取并比较
        try:
            with open(self.config.backup_path, 'r', encoding='utf-8') as f:
                old_manifest = json.load(f)
            with open(new_manifest_path, 'r', encoding='utf-8') as f:
                new_manifest = json.load(f)

            old_files = old_manifest.get("files", {})
            new_files = new_manifest.get("files", {})

            if json.dumps(old_files, sort_keys=True) == json.dumps(new_files, sort_keys=True):
                return self._handle_no_change()
            else:
                return self._handle_changed(len(old_files), len(new_files))

        except Exception as e:
            console.print(f"[red]比较 manifest 时出错: {e}[/red]")
            return 1

    def _handle_no_change(self) -> int:
        """处理无变化情况"""
        # 恢复备份
        shutil.move(str(self.config.backup_path), str(self.config.manifest_path))

        console.print()
        console.print("─" * 70, style="yellow")
        console.print("[bold yellow]               ⚠️  课程文件没有变化[/bold yellow]")
        console.print("─" * 70, style="yellow")
        console.print()
        console.print("[blue]检测结果:[/blue]")
        console.print("  [cyan]→[/cyan] manifest.json 中的文件清单完全相同")
        console.print()
        console.print("[yellow]但是，可能需要生成/更新预打包 ZIP！[/yellow]")
        console.print()

        # 询问是否继续
        if Confirm.ask("[yellow]是否继续执行预打包和上传步骤？[/yellow]", default=True):
            console.print("[green]继续执行更新步骤...[/green]")
            return 0
        else:
            console.print()
            console.print("[green]项目已是最新状态！[/green]")
            return 2

    def _handle_changed(self, old_count: int, new_count: int) -> int:
        """处理有变化情况"""
        diff = new_count - old_count
        console.print(f"[yellow]检测到文件变化！[/yellow]")
        console.print(f"  原文件数: {old_count}")
        console.print(f"  新文件数: {new_count}")
        console.print(f"  变化: {diff:+d} 个文件")
        console.print()
        console.print("[green]继续执行更新步骤...[/green]")
        self._cleanup()
        return 0

    def _handle_error(self, msg: str, output: str) -> int:
        """处理错误"""
        console.print(f"[red]错误: {msg}[/red]")
        if output:
            console.print(f"[dim]{output}[/dim]")
        return 1

    def _cleanup(self):
        """清理备份文件"""
        if self.config.backup_path.exists():
            self.config.backup_path.unlink()


class ManifestGenerator(StepExecutor):
    """步骤 1: 生成 manifest"""

    def __init__(self, config: Config, step_num: int, total_steps: int):
        super().__init__(config, step_num, total_steps, "扫描课程目录，生成 manifest.json")

    def execute(self) -> bool:
        self._show_header(
            "扫描 content/ 目录下的所有课程文件，生成文件清单 manifest.json，"
            "同时提取课程信息到 course-info.json"
        )

        with Progress(
            SpinnerColumn(),
            TextColumn("[progress.description]{task.description}"),
            console=console
        ) as progress:
            task = progress.add_task("[cyan]扫描课程文件...", total=None)

            success, output = self._run_command(
                ["npm", "run", "content:scan"],
                cwd=self.config.update_dir,
                description=""
            )
            progress.update(task, completed=True)

        if not success:
            return self._show_error(f"生成 manifest.json 失败\n{output}")

        # 复制 manifest 到 update/data
        manifest_src = self.config.manifest_path
        manifest_dst = self.config.update_dir / "data" / "manifest.json"
        if manifest_src.exists():
            shutil.copy2(manifest_src, manifest_dst)

        self._show_success("manifest.json 和 course-info.json 已生成")
        return True


class PrepackageStep(StepExecutor):
    """步骤 2: 预打包"""

    def __init__(self, config: Config, step_num: int, total_steps: int):
        super().__init__(config, step_num, total_steps, "预打包一级文件夹")

    def execute(self) -> bool:
        self._show_header("使用系统 zip 命令预打包所有一级子文件夹")

        success, output = self._run_command(
            ["node", "scripts/prepackage-folders.js"],
            cwd=self.config.update_dir
        )

        if not success:
            return self._show_error(f"预打包失败\n{output}")

        self._show_success("预打包完成")
        return True


class UploadManifestStep(StepExecutor):
    """步骤 3 (本地模式): 上传 manifest 到本地 R2"""

    def __init__(self, config: Config, step_num: int, total_steps: int):
        super().__init__(config, step_num, total_steps, "上传 manifest.json 到本地 R2")

    def execute(self) -> bool:
        self._show_header("使用 --local 模式上传到本地 R2，供本地 Worker 调试使用")

        success, output = self._run_command(
            ["node", "scripts/upload-manifest.js", "--debug"],
            cwd=self.config.update_dir
        )

        if not success:
            return self._show_error(f"上传 manifest.json 到本地 R2 失败\n{output}")

        self._show_success("manifest.json 已成功上传到本地 R2")
        return True


class UploadIncrementalStep(StepExecutor):
    """步骤 4: 增量上传课程文件"""

    def __init__(self, config: Config, step_num: int, total_steps: int, local: bool = True):
        super().__init__(
            config, step_num, total_steps,
            "增量上传课程文件到本地 R2" if local else "增量上传课程文件到 Cloudflare R2"
        )
        self.local = local

    def execute(self) -> bool:
        desc = "扫描 content/ 目录，只上传新增或修改的文件"
        if not self.local:
            desc += "\n\n[green]为什么这一步在 GitHub push 之前？[/green]\n"
            desc += "  [cyan]→[/cyan] 确保 manifest 中引用的所有文件都已存在于 R2\n"
            desc += "  [cyan]→[/cyan] 避免用户点击下载时出现 '文件不存在' 的错误"

        self._show_header(desc)

        cmd = ["node", "scripts/upload-incremental.js"]
        if self.local:
            cmd.append("--debug")

        success, output = self._run_command(cmd, cwd=self.config.update_dir)

        if not success:
            env = "本地 R2" if self.local else "R2"
            return self._show_error(f"上传文件到 {env} 失败\n{output}")

        self._show_success(f"课程文件已同步到 {'本地 R2' if self.local else 'R2'}")
        return True


class UploadPrepackedStep(StepExecutor):
    """步骤 5: 上传预打包 ZIP"""

    def __init__(self, config: Config, step_num: int, total_steps: int, local: bool = True):
        super().__init__(
            config, step_num, total_steps,
            "上传预打包 ZIP 到本地 R2" if local else "上传预打包 ZIP 到 Cloudflare R2"
        )
        self.local = local

    def execute(self) -> bool:
        self._show_header("增量上传预打包 ZIP，删除旧包")

        cmd = ["node", "scripts/upload-prepacked.js"]
        if self.local:
            cmd.append("--debug")
        else:
            cmd.append("--remote")

        success, output = self._run_command(cmd, cwd=self.config.update_dir)

        if not success:
            env = "本地 R2" if self.local else "R2"
            return self._show_error(f"上传预打包 ZIP 到 {env} 失败\n{output}")

        self._show_success(f"预打包 ZIP 已同步到 {'本地 R2' if self.local else 'R2'}")
        return True


class GitCommitStep(StepExecutor):
    """步骤 5 (完整模式): 提交到 GitHub"""

    def __init__(self, config: Config, step_num: int, total_steps: int):
        super().__init__(config, step_num, total_steps, "提交前端项目到 GitHub 仓库")

    def execute(self) -> bool:
        desc = (
            "提交代码到 GitHub，触发 GitHub Actions 自动刷新 Worker 缓存\n\n"
            "[green]为什么这是最后一步？[/green]\n"
            "  [cyan]→[/cyan] GitHub push 会触发 Actions 调用 Worker 的 /refresh-manifest\n"
            "  [cyan]→[/cyan] Worker 会从 GitHub raw 获取最新的 manifest 并写入 R2\n"
            "  [cyan]→[/cyan] 此时 R2 中的文件都已准备就绪\n"
            "  [cyan]→[/cyan] 用户下载时不会出现文件缺失的问题"
        )
        self._show_header(desc)

        # 检查是否有变化
        os.chdir(self.config.frontend_dir)

        result = subprocess.run(
            ["git", "diff", "--cached", "--quiet"],
            capture_output=True
        )

        if result.returncode == 0:
            console.print("[yellow]项目中没有任何变动，无需提交。[/yellow]")
            self.config.skip_git = True
            return True

        # 询问 commit message
        if not self._ask_commit_message():
            console.print("[yellow]已跳过 Git 提交。[/yellow]")
            console.print()
            console.print("[blue]提示:[/blue] 如需提交，请手动运行 git commit 和 git push")
            self.config.skip_git = True
            return True

        # 执行 git 操作
        with Progress(
            SpinnerColumn(),
            TextColumn("[progress.description]{task.description}"),
            console=console
        ) as progress:
            # git add
            task = progress.add_task("[cyan]添加文件到暂存区...", total=None)
            result = subprocess.run(["git", "add", "."], capture_output=True, text=True)
            if result.returncode != 0:
                progress.update(task, completed=True)
                return self._show_error(f"git add 失败: {result.stderr}")
            progress.update(task, completed=True)

            # git commit
            task = progress.add_task("[cyan]提交更改...", total=None)
            result = subprocess.run(
                ["git", "commit", "-m", self.config.commit_msg],
                capture_output=True, text=True
            )
            if result.returncode != 0:
                progress.update(task, completed=True)
                return self._show_error(f"git commit 失败: {result.stderr}")
            progress.update(task, completed=True)

            # git push
            task = progress.add_task("[cyan]推送到远程仓库...", total=None)
            result = subprocess.run(
                ["git", "push", "origin", "main"],
                capture_output=True, text=True
            )
            if result.returncode != 0:
                progress.update(task, completed=True)
                return self._show_error(f"git push 失败: {result.stderr}")
            progress.update(task, completed=True)

        self._show_success("前端项目已成功提交到 GitHub 仓库")
        console.print()
        console.print("[blue]提示:[/blue] GitHub Actions 会自动触发，刷新 Worker 缓存")
        console.print("      可以在 GitHub 仓库的 Actions 页面查看执行状态")
        return True

    def _ask_commit_message(self) -> bool:
        """询问 commit message"""
        default_msg = self.config.commit_msg

        console.print()
        console.print("─" * 70, style="cyan")
        console.print("[bold yellow][Git Commit][/bold yellow] 请选择提交信息")
        console.print("─" * 70, style="cyan")
        console.print()
        console.print(f"  默认提交信息：")
        console.print(f"    [blue]\"{default_msg}\"[/blue]")
        console.print()

        choices = {
            "D": "使用默认",
            "C": "自定义",
            "Q": "跳过提交"
        }

        choice = Prompt.ask(
            "[yellow]请选择[/yellow]",
            choices=list(choices.keys()),
            default="D"
        )

        if choice == "D":
            console.print(f"[green]→ 使用默认提交信息[/green]")
            return True
        elif choice == "C":
            msg = Prompt.ask("[yellow]请输入提交信息[/yellow]")
            if msg.strip():
                self.config.commit_msg = msg.strip()
                console.print(f"[green]→ 使用自定义提交信息：[/green][blue]\"{self.config.commit_msg}\"[/blue]")
                return True
            else:
                console.print("[red]提交信息不能为空[/red]")
                return self._ask_commit_message()
        else:  # Q
            return False


class UpdateManager:
    """更新管理器 - 主控制器"""

    def __init__(self):
        self.config = self._init_config()
        self.ui = UIHelper()

    def _init_config(self) -> Config:
        """初始化配置"""
        # 获取项目根目录
        script_path = Path(__file__).resolve()
        project_root = script_path.parent.parent.parent
        return Config(project_root=project_root)

    def run(self):
        """运行主流程"""
        try:
            self._show_intro()
            self._select_mode()
            self._show_plan()
            self._confirm_execute()
            self._execute_steps()
            self._show_completion()
        except KeyboardInterrupt:
            console.print()
            console.print("[yellow]操作已取消。[/yellow]")
            sys.exit(0)
        except Exception as e:
            console.print()
            console.print(f"[red]发生错误: {e}[/red]")
            import traceback
            console.print(traceback.format_exc())
            sys.exit(1)

    def _show_intro(self):
        """显示介绍"""
        self.ui.show_banner()
        self.ui.show_important_notice()

    def _select_mode(self):
        """选择运行模式"""
        console.print(self.ui.create_mode_table())
        console.print()

        choice = Prompt.ask(
            "[yellow]请选择模式[/yellow]",
            choices=["1", "2"],
            default="1"
        )

        if choice == "1":
            self.config.mode = Mode.LOCAL
            console.print("[green]→ 已选择：本地调试模式[/green]")
        else:
            self.config.mode = Mode.FULL
            console.print("[green]→ 已选择：完整发布模式[/green]")

        console.print()

    def _show_plan(self):
        """显示执行计划"""
        console.print(self.ui.create_plan_table(self.config.mode))
        console.print()

    def _confirm_execute(self):
        """确认执行"""
        if not Confirm.ask("[yellow]确认开始执行？[/yellow]", default=True):
            console.print("[red]操作已取消。[/red]")
            sys.exit(0)
        console.print()

    def _execute_steps(self):
        """执行所有步骤"""
        # 步骤 0: 检测变化
        total_steps = 6 if self.config.mode == Mode.LOCAL else 5

        detector = ChangeDetector(self.config, total_steps)
        result = detector.execute()

        if result == 2:  # 无变化，提前退出
            sys.exit(0)
        elif result == 1:  # 错误
            sys.exit(1)

        # 根据模式执行不同步骤
        if self.config.mode == Mode.LOCAL:
            self._execute_local_mode(total_steps)
        else:
            self._execute_full_mode(total_steps)

    def _execute_local_mode(self, total_steps: int):
        """执行本地模式步骤"""
        steps: List[StepExecutor] = [
            ManifestGenerator(self.config, 1, total_steps),
            PrepackageStep(self.config, 2, total_steps),
            UploadManifestStep(self.config, 3, total_steps),
            UploadIncrementalStep(self.config, 4, total_steps, local=True),
            UploadPrepackedStep(self.config, 5, total_steps, local=True),
        ]

        for step in steps:
            if not step.execute():
                sys.exit(1)

    def _execute_full_mode(self, total_steps: int):
        """执行完整模式步骤"""
        steps: List[StepExecutor] = [
            ManifestGenerator(self.config, 1, total_steps),
            PrepackageStep(self.config, 2, total_steps),
            UploadIncrementalStep(self.config, 3, total_steps, local=False),
            UploadPrepackedStep(self.config, 4, total_steps, local=False),
            GitCommitStep(self.config, 5, total_steps),
        ]

        for step in steps:
            if not step.execute():
                sys.exit(1)

    def _show_completion(self):
        """显示完成信息"""
        console.print()
        console.print("═" * 70, style="cyan")
        console.print("[bold green]                    ✅ 所有更新操作已完成！[/bold green]")
        console.print("═" * 70, style="cyan")
        console.print()

        # 创建完成摘要表格
        table = Table(
            title="[bold blue]完成总结",
            box=box.ROUNDED,
            border_style="green"
        )
        table.add_column("项目", style="cyan")
        table.add_column("状态", style="green")

        table.add_row("manifest.json 已生成", "✓")
        table.add_row("course-info.json 已生成", "✓")
        table.add_row("一级文件夹已预打包", "✓")

        if self.config.mode == Mode.LOCAL:
            table.add_row("manifest.json 已上传到本地 R2", "✓")
            table.add_row("课程文件已上传到本地 R2", "✓")
            table.add_row("预打包 ZIP 已上传到本地 R2", "✓")
        else:
            table.add_row("课程文件已同步到 R2", "✓")
            table.add_row("预打包 ZIP 已同步到 R2", "✓")
            if not self.config.skip_git:
                table.add_row("前端代码已推送到 GitHub", "✓")
                table.add_row("Worker 将从 GitHub 获取 manifest", "✓")

        console.print(table)
        console.print()

        if self.config.mode == Mode.LOCAL:
            console.print("[yellow]现在可以启动本地 Worker 进行调试了。[/yellow]")
            console.print("  [dim]cd worker && npm run dev[/dim]")
        else:
            if self.config.skip_git:
                console.print("[yellow]R2 文件已更新，但 GitHub 未推送。[/yellow]")
                console.print("[dim]如需刷新 Worker，请手动 push。[/dim]")
            else:
                console.print("[yellow]现在可以访问网站验证更新是否生效。[/yellow]")

        console.print()


def main():
    """入口函数"""
    manager = UpdateManager()
    manager.run()


if __name__ == "__main__":
    main()
